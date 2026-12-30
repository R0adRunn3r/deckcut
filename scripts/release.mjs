#!/usr/bin/env node
/**
 * Usage:
 *   npm run release                       # Suggest a bump from the commits and ask
 *   npm run release -- --patch            # Bump patch version
 *   npm run release -- --minor            # Bump minor version
 *   npm run release -- --major            # Bump major version
 *   npm run release -- 1.0.0              # Release a specific version
 *   npm run release -- --dry-run          # Preview without making changes
 *   npm run release -- --revert           # Delete the latest tag and its GitHub release
 *   npm run release -- --revert v1.0.0    # Same, for a specific release
 *   npm run release -- --promote-stable   # Promote the latest release to the stable channel
 *   npm run release -- --skip-validation  # Skip build and lint
 */

import { execSync, spawn } from 'child_process';
import { readFileSync, writeFileSync } from 'fs';
import { createInterface } from 'readline';

const RED = '\x1b[31m';
const GREEN = '\x1b[32m';
const YELLOW = '\x1b[33m';
const BLUE = '\x1b[34m';
const GRAY = '\x1b[90m';
const NC = '\x1b[0m';

const info = (msg) => console.log(`${BLUE}ℹ${NC}  ${msg}`);
const success = (msg) => console.log(`${GREEN}✓${NC}  ${msg}`);
const warn = (msg) => console.log(`${YELLOW}⚠${NC}  ${msg}`);
const error = (msg) => { console.log(`${RED}✗${NC}  ${msg}`); process.exit(1); };

const args = process.argv.slice(2);
const isPatch = args.includes('--patch');
const isMinor = args.includes('--minor');
const isMajor = args.includes('--major');
const isDryRun = args.includes('--dry-run');
const isRevert = args.includes('--revert');
const isPromoteStable = args.includes('--promote-stable');
const skipValidation = args.includes('--skip-validation');

const explicitVersion = args.find(arg => !arg.startsWith('--') && /^v?\d+\.\d+\.\d+/.test(arg));

// A failed command exits the process, unless throwOnError (for try blocks) or ignoreError is set
const run = (cmd, options = {}) => {
    try {
        const result = execSync(cmd, { encoding: 'utf8', stdio: options.silent ? 'pipe' : 'inherit', ...options });
        return result ? result.trim() : '';
    } catch (e) {
        if (options.ignoreError) {
            return '';
        }
        if (options.throwOnError) {
            throw new Error(`Command failed: ${cmd}\n${e.message}`);
        }
        error(`Command failed: ${cmd}\n${e.message}`);
    }
};

const prompt = (question) => {
    const rl = createInterface({ input: process.stdin, output: process.stdout });
    return new Promise((resolve) => {
        rl.question(question, (answer) => {
            rl.close();
            resolve(answer.toLowerCase());
        });
    });
};

const promptMultiLine = (question) => {
    const rl = createInterface({ input: process.stdin, output: process.stdout });
    return new Promise((resolve) => {
        console.log(question);
        console.log(`${GRAY}(Enter your notes, then press Enter twice to finish)${NC}`);
        let lines = [];
        let emptyCount = 0;
        rl.on('line', (line) => {
            if (line === '') {
                emptyCount++;
                if (emptyCount >= 1) {
                    rl.close();
                    resolve(lines.join('\n'));
                    return;
                }
            } else {
                emptyCount = 0;
            }
            lines.push(line);
        });
    });
};

// "owner/repo" from the origin remote
const getGitHubRepoSlug = () => {
    const remote = run('git remote get-url origin', { silent: true, ignoreError: true });
    if (!remote) return null;

    // git@github.com:user/repo.git or https://github.com/user/repo.git
    let match = remote.match(/github\.com[:/](.+?)(?:\.git)?$/);
    if (match) {
        return match[1].replace(/\.git$/, '');
    }
    return null;
};

const getGitHubRepoUrl = () => {
    const slug = getGitHubRepoSlug();
    return slug ? `https://github.com/${slug}` : null;
};

const isValidSemver = (version) => {
    const semverRegex = /^v?\d+\.\d+\.\d+(-[a-zA-Z0-9.]+)?$/;
    return semverRegex.test(version);
};

// Returns 'local', 'remote' or false
const tagExists = (tag) => {
    const localTag = run(`git tag -l "${tag}"`, { silent: true });
    if (localTag) return 'local';

    const remoteTag = run(`git ls-remote --tags origin "refs/tags/${tag}"`, { silent: true, ignoreError: true });
    if (remoteTag) return 'remote';

    return false;
};

const checkConnectivity = () => {
    const result = run('git ls-remote --exit-code origin HEAD', { silent: true, ignoreError: true });
    return result !== '';
};

const checkGhAuth = () => {
    const ghAvailable = run('which gh', { silent: true, ignoreError: true });
    if (!ghAvailable) return { available: false, authenticated: false };

    const authStatus = run('gh auth status 2>&1', { silent: true, ignoreError: true });
    const authenticated = authStatus.includes('Logged in');
    return { available: true, authenticated };
};

const runValidation = () => {
    info('Running pre-release validation...');
    console.log('');

    info('Building client...');
    run('npm run build --prefix client', { throwOnError: true });
    success('Build passed!');

    info('Linting client...');
    run('npm run lint --prefix client', { throwOnError: true });
    success('Lint passed!');

    console.log('');
    success('Pre-release validation complete!');
};

const getCommitsSinceLastRelease = () => {
    const lastReleaseCommit = run('git log --grep="^chore: bump version" -1 --format="%H"', { silent: true, ignoreError: true });
    const range = lastReleaseCommit ? `${lastReleaseCommit}..HEAD` : 'HEAD';
    // ANSI codes would break the regular expressions in analyzeCommits
    const commits = run(`git log ${range} --oneline --no-color`, { silent: true, ignoreError: true });
    return { lastReleaseCommit, commits: commits || '' };
};

// Suggests a bump type from conventional commit prefixes
const analyzeCommits = (commits) => {
    if (!commits) return { suggested: 'minor', reason: 'no commits found', counts: {} };

    const lines = commits.split('\n').filter(Boolean);
    const counts = { major: 0, minor: 0, patch: 0 };
    let hasBreakingChange = false;

    // The type may follow a prefix such as [TESTING]
    const featPattern = /(?:^|\]\s*)feat(\(.+\))?:/i;
    const patchPattern = /(?:^|\]\s*)(fix|refactor|chore|docs|style|test|perf|ci|build)(\(.+\))?:/i;

    for (const line of lines) {
        const message = line.replace(/^[a-f0-9]+\s+/, '');

        if (/release:major/i.test(message)) {
            hasBreakingChange = true;
            counts.major++;
        }
        else if (featPattern.test(message)) {
            counts.minor++;
        }
        else if (patchPattern.test(message)) {
            counts.patch++;
        }
    }

    let suggested = 'minor';
    let reason = 'default (no conventional commits detected)';

    if (hasBreakingChange || counts.major > 0) {
        suggested = 'major';
        reason = `${counts.major} breaking change(s) detected`;
    } else if (counts.minor > 0) {
        suggested = 'minor';
        reason = `${counts.minor} feat commit(s) detected`;
    } else if (counts.patch > 0) {
        suggested = 'patch';
        reason = `${counts.patch} fix/refactor commit(s) detected`;
    }

    return { suggested, reason, counts };
};

// Resolves to null when Gemini CLI fails or times out
const startReleaseNotesGeneration = (commits, version) => {
    const promptText = `Generate release notes for version ${version}. Output ONLY the formatted notes - no introduction, no "Here are the notes", just the categorized bullet points. Use markdown headers (###) for categories like Features, Fixes, etc. Be concise.\n\nCommits:\n${commits}`;
    const escapedPrompt = promptText.replace(/"/g, '\\"');

    return new Promise((resolve) => {
        let output = '';
        let resolved = false;

        // A 'gemini' shell alias is not available in a spawned shell
        const child = spawn('sh', ['-c', `echo "${escapedPrompt}" | npx --yes https://github.com/google-gemini/gemini-cli`], {
            stdio: ['pipe', 'pipe', 'pipe']
        });

        const timeout = setTimeout(() => {
            if (!resolved) {
                resolved = true;
                child.kill('SIGTERM');
                warn('Gemini CLI timed out after 2 minutes');
                resolve(null);
            }
        }, 120000);

        child.stdout.on('data', (data) => {
            output += data.toString();
        });

        child.on('close', (code) => {
            if (!resolved) {
                resolved = true;
                clearTimeout(timeout);
                if (code === 0 && output.trim()) {
                    resolve(output.trim());
                } else {
                    resolve(null);
                }
            }
        });

        child.on('error', () => {
            if (!resolved) {
                resolved = true;
                clearTimeout(timeout);
                resolve(null);
            }
        });
    });
};

const getInteractiveChangelog = async (newVersion, geminiPromise = null) => {
    const { lastReleaseCommit, commits } = getCommitsSinceLastRelease();

    console.log('');
    console.log('━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━');
    console.log('  Commits since last release' + (lastReleaseCommit ? ` (${lastReleaseCommit.substring(0, 7)})` : ''));
    console.log('━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━');
    if (commits) {
        console.log(GRAY + commits + NC);
    } else {
        console.log(GRAY + '(no commits found)' + NC);
    }
    console.log('━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━');
    console.log('');

    if (commits) {
        info('Generating release notes with Gemini CLI...');

        const notesPromise = geminiPromise || startReleaseNotesGeneration(commits, newVersion);
        const notes = await notesPromise;

        if (notes) {
            console.log('');
            console.log('Generated release notes:');
            console.log(GRAY + '────────────────────────' + NC);
            console.log(notes);
            console.log(GRAY + '────────────────────────' + NC);
            console.log('');

            const action = await prompt('[Y]es / [e]dit / [m]anual / [s]kip: ');
            if (action === 'y' || action === '') {
                return notes;
            } else if (action === 'e') {
                return await promptMultiLine('Enter your release notes:');
            } else if (action === 'm') {
                return await promptMultiLine('Enter your release notes:');
            } else if (action === 's') {
                info('Skipping release notes');
                return '';
            }
            return '';
        } else {
            info('Gemini CLI not available or failed - falling back to manual');
        }
    }

    const addNotes = await prompt('Add release notes manually? [Y/n]: ');
    if (addNotes !== 'n') {
        return await promptMultiLine('Enter your release notes:');
    }

    return '';
};

async function main() {
    console.log('');
    info('Deckcut Release Script');
    console.log('');

    const status = run('git status --porcelain', { silent: true });
    if (status) {
        error('Working directory has uncommitted changes. Please commit or stash them first.');
    }

    const branch = run('git branch --show-current', { silent: true });
    if (branch !== 'main') {
        warn(`You're on branch '${branch}', not 'main'.`);
        const answer = await prompt('Continue anyway? [Y/n]: ');
        if (answer === 'n') process.exit(0);
    }

    info('Checking network connectivity...');
    if (!checkConnectivity()) {
        error('Cannot reach GitHub. Check your internet connection.');
    }
    success('Connected to GitHub');

    const ghStatus = checkGhAuth();
    if (ghStatus.available && !ghStatus.authenticated) {
        warn('gh CLI not authenticated. GitHub Release creation may require manual setup.');
        warn('Run: gh auth login');
    }

    if (branch === 'main') {
        info('Pulling latest changes...');
        run('git pull --rebase');
    } else {
        info('Skipping git pull on feature branch (no upstream tracking assumed)');
    }

    if (isRevert) {
        let tagToRevert = explicitVersion;

        if (!tagToRevert) {
            const latestTag = run('git describe --tags --abbrev=0', { silent: true, ignoreError: true });
            if (!latestTag) {
                error('No tags found to revert');
            }
            tagToRevert = latestTag;
        }

        if (!tagToRevert.startsWith('v')) {
            tagToRevert = `v${tagToRevert}`;
        }

        const exists = tagExists(tagToRevert);
        if (!exists) {
            error(`Tag ${tagToRevert} does not exist`);
        }

        console.log('');
        console.log('━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━');
        console.log('  Revert Release');
        console.log('━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━');
        console.log(`  Tag to delete:    ${tagToRevert}`);
        console.log('━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━');
        console.log('');
        warn('This will delete the tag and GitHub Release.');
        console.log('');

        if (isDryRun) {
            warn('[DRY RUN] No changes will be made');
            process.exit(0);
        }

        const revertAnswer = await prompt('Proceed with revert? [Y/n]: ');
        if (revertAnswer === 'n') {
            info('Revert cancelled');
            process.exit(0);
        }

        info(`Deleting local tag ${tagToRevert}...`);
        run(`git tag -d "${tagToRevert}"`, { silent: true, ignoreError: true });

        info(`Deleting remote tag ${tagToRevert}...`);
        run(`git push origin --delete "${tagToRevert}"`, { silent: true, ignoreError: true });

        const repoSlug = getGitHubRepoSlug();

        if (ghStatus.available && ghStatus.authenticated && repoSlug) {
            info(`Deleting GitHub Release ${tagToRevert}...`);
            run(`gh release delete "${tagToRevert}" --repo "${repoSlug}" --yes 2>/dev/null`, { silent: true, ignoreError: true });
            success(`GitHub Release ${tagToRevert} deleted (if it existed)`);
        } else if (!ghStatus.available) {
            const repoUrl = getGitHubRepoUrl();
            warn('gh CLI not found. You may need to delete the GitHub Release manually.');
            warn(`Visit: ${repoUrl ? `${repoUrl}/releases` : 'GitHub releases page'}`);
        }

        console.log('');
        success(`Release ${tagToRevert} reverted!`);
        console.log('');
        process.exit(0);
    }

    if (isPromoteStable) {
        console.log('');
        console.log('━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━');
        console.log('  Promote Latest to Stable');
        console.log('━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━');

        const repoSlug = getGitHubRepoSlug();
        if (!repoSlug) {
            error('Could not determine GitHub repository.');
        }

        const ghStatus = checkGhAuth();
        if (!ghStatus.available || !ghStatus.authenticated) {
            error('gh CLI must be installed and authenticated. Run: gh auth login');
        }

        const latestTag = run('gh release list --limit 1 --json tagName -q ".[0].tagName"', { silent: true, ignoreError: true });
        if (!latestTag) {
            error('No releases found to promote.');
        }

        console.log(`  Latest release: ${latestTag}`);
        console.log('━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━');
        console.log('');

        if (isDryRun) {
            warn('[DRY RUN] Would trigger promote-stable workflow');
            process.exit(0);
        }

        const confirmAnswer = await prompt('Promote this release to stable channel? [Y/n]: ');
        if (confirmAnswer === 'n') {
            info('Promote cancelled');
            process.exit(0);
        }

        info('Triggering promote-stable workflow...');
        run(`gh workflow run release.yml --repo "${repoSlug}" -f promote_stable=true`, { silent: true, throwOnError: true });

        console.log('');
        success('Promote-stable workflow triggered!');
        info(`Check progress at: https://github.com/${repoSlug}/actions`);
        console.log('');
        process.exit(0);
    }

    if (explicitVersion && !isValidSemver(explicitVersion)) {
        error(`Invalid version format: ${explicitVersion}. Expected: X.Y.Z or X.Y.Z-prerelease`);
    }

    const pkg = JSON.parse(readFileSync('package.json', 'utf8'));
    let currentVersion = pkg.version;
    info(`package.json version: ${currentVersion}`);

    // package.json can be behind the remote tags: the higher version is the base
    const remoteTagsOut = run('git ls-remote --tags origin "v*"', { silent: true, ignoreError: true });
    if (remoteTagsOut) {
        const tagLines = remoteTagsOut.split('\n');
        const semverTags = tagLines
            .map(line => {
                const match = line.match(/refs\/tags\/(v\d+\.\d+\.\d+)$/);
                return match ? match[1].substring(1) : null;
            })
            .filter(Boolean);

        if (semverTags.length > 0) {
            semverTags.sort((a, b) => {
                const [aMajor, aMinor, aPatch] = a.split('.').map(Number);
                const [bMajor, bMinor, bPatch] = b.split('.').map(Number);
                if (aMajor !== bMajor) return aMajor - bMajor;
                if (aMinor !== bMinor) return aMinor - bMinor;
                return aPatch - bPatch;
            });

            const highestTag = semverTags[semverTags.length - 1];
            const [tMajor, tMinor, tPatch] = highestTag.split('.').map(Number);
            const [pMajor, pMinor, pPatch] = currentVersion.split('.').map(Number);

            let useTag = false;
            if (tMajor > pMajor) useTag = true;
            else if (tMajor === pMajor && tMinor > pMinor) useTag = true;
            else if (tMajor === pMajor && tMinor === pMinor && tPatch > pPatch) useTag = true;

            if (useTag) {
                info(`Highest remote tag (v${highestTag}) is higher than package.json (${currentVersion}). Using tag as base.`);
                currentVersion = highestTag;
            }
        }
    }

    info(`Base version for bump: ${currentVersion}`);

    let newVersion;
    let bumpType = 'explicit';

    if (explicitVersion) {
        newVersion = explicitVersion.replace(/^v/, '');
    } else {
        const versionMatch = currentVersion.match(/^(\d+)\.(\d+)\.(\d+)(-.*)?$/);
        if (!versionMatch) {
            error(`Cannot parse current version: ${currentVersion}`);
        }

        let [, major, minor, patch] = versionMatch.map(Number);

        if (isMajor || isMinor || isPatch) {
            bumpType = isMajor ? 'major' : isMinor ? 'minor' : 'patch';
        } else {
            const { commits: analysisCommits } = getCommitsSinceLastRelease();
            const analysis = analyzeCommits(analysisCommits);

            console.log('');
            info(`Commit analysis: ${analysis.reason}`);

            const majorOpt = analysis.suggested === 'major' ? `${YELLOW}[M]ajor${NC}` : '[m]ajor';
            const minorOpt = analysis.suggested === 'minor' ? `${YELLOW}m[I]nor${NC}` : 'm[i]nor';
            const patchOpt = analysis.suggested === 'patch' ? `${YELLOW}[P]atch${NC}` : '[p]atch';

            const bumpAnswer = await prompt(`Which bump type? ${majorOpt} / ${minorOpt} / ${patchOpt}: `);

            if (bumpAnswer === 'm' || bumpAnswer === 'M') {
                bumpType = 'major';
            } else if (bumpAnswer === 'i' || bumpAnswer === 'I' || bumpAnswer === '') {
                bumpType = bumpAnswer === '' ? analysis.suggested : 'minor';
            } else if (bumpAnswer === 'p' || bumpAnswer === 'P') {
                bumpType = 'patch';
            } else {
                bumpType = analysis.suggested;
            }
        }

        switch (bumpType) {
            case 'major': major++; minor = 0; patch = 0; break;
            case 'minor': minor++; patch = 0; break;
            case 'patch': patch++; break;
        }

        newVersion = `${major}.${minor}.${patch}`;
    }

    const existingTag = tagExists(`v${newVersion}`);
    if (existingTag) {
        error(`Tag v${newVersion} already exists (${existingTag}). Use --revert first or choose a different version.`);
    }

    // Started early, to run while the validation does
    const { commits: changelogCommits } = getCommitsSinceLastRelease();
    let geminiPromise = null;
    if (changelogCommits) {
        info('Starting AI release notes generation in background...');
        geminiPromise = startReleaseNotesGeneration(changelogCommits, newVersion);
    }

    if (!skipValidation) {
        console.log('');
        runValidation();
    } else {
        warn('Skipping pre-release validation (--skip-validation)');
    }

    const releaseType = 'stable';
    const channel = 'latest';

    const releaseNotes = await getInteractiveChangelog(newVersion, geminiPromise);

    console.log('');
    console.log('━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━');
    console.log(isDryRun ? '  [DRY RUN] Release Summary' : '  Release Summary');
    console.log('━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━');
    console.log(`  Repository:       ${getGitHubRepoSlug() || 'unknown'}`);
    console.log(`  Current version:  ${currentVersion}`);
    console.log(`  New version:      ${newVersion}`);
    console.log(`  Bump type:        ${bumpType}`);
    console.log(`  Release type:     ${releaseType}`);
    console.log(`  Update channel:   ${channel}`);
    console.log(`  Git tag:          v${newVersion}`);
    if (releaseNotes) {
        console.log(`  Release notes:    (${releaseNotes.split('\n').length} lines)`);
    }
    console.log('━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━');
    console.log('');

    if (isDryRun) {
        if (releaseNotes) {
            console.log('Release notes preview:');
            console.log(GRAY + '────────────────────────' + NC);
            console.log(releaseNotes);
            console.log(GRAY + '────────────────────────' + NC);
            console.log('');
        }
        warn('[DRY RUN] No changes will be made');
        process.exit(0);
    }

    const confirmAnswer = await prompt('Proceed with release? [Y/n]: ');
    if (confirmAnswer === 'n') {
        info('Release cancelled');
        process.exit(0);
    }

    // What cleanup() has to undo
    let filesModified = false;
    let committed = false;
    let tagged = false;

    const cleanup = () => {
        console.log('');
        warn('Release failed! Rolling back changes...');

        if (tagged) {
            info('Deleting tag...');
            run(`git tag -d "v${newVersion}"`, { silent: true, ignoreError: true });
        }

        if (committed) {
            info('Reverting commit...');
            run('git reset --hard HEAD~1', { silent: true, ignoreError: true });
        } else if (filesModified) {
            info('Restoring package.json and CHANGELOG.md...');
            for (const file of ['package.json', 'CHANGELOG.md']) {
                run(`git restore --staged ${file}`, { silent: true, ignoreError: true });
                run(`git restore ${file}`, { silent: true, ignoreError: true });
            }
        }

        console.log('');
        info('Rollback complete. Working directory restored.');
    };

    try {
        info(`Updating version to ${newVersion}...`);
        pkg.version = newVersion;
        writeFileSync('package.json', JSON.stringify(pkg, null, 2) + '\n');
        filesModified = true;

        if (releaseNotes) {
            info('Updating CHANGELOG.md...');
            const today = new Date().toISOString().split('T')[0];
            const changelogEntry = `## [${newVersion}] - ${today}\n\n${releaseNotes}\n\n`;
            try {
                const existingChangelog = readFileSync('CHANGELOG.md', 'utf8');
                writeFileSync('CHANGELOG.md', changelogEntry + existingChangelog);
            } catch {
                writeFileSync('CHANGELOG.md', `# Changelog\n\n${changelogEntry}`);
            }
            run('git add CHANGELOG.md', { silent: true, throwOnError: true });
        }

        info('Committing version bump...');
        run('git add package.json', { silent: true, throwOnError: true });
        run(`git commit -m "chore: bump version to ${newVersion}"`, { silent: true, throwOnError: true });
        committed = true;

        info(`Creating tag v${newVersion}...`);
        if (releaseNotes) {
            // The default cleanup would strip the "###" headings as comments
            run(`git tag -a "v${newVersion}" --cleanup=whitespace -F -`, { silent: true, throwOnError: true, input: releaseNotes });
        } else {
            run(`git tag "v${newVersion}"`, { silent: true, throwOnError: true });
        }
        tagged = true;

        info('Pushing changes and tag...');
        try {
            const hasUpstream = run(`git config branch.${branch}.remote`, { silent: true, ignoreError: true });
            if (hasUpstream) {
                run('git push', { silent: true, throwOnError: true });
            } else {
                run(`git push --set-upstream origin ${branch}`, { silent: true, throwOnError: true });
            }
            run('git push --tags', { silent: true, throwOnError: true });
        } catch (e) {
            if (e.message.includes('protected branch')) {
                throw new Error('Push rejected: Branch is protected. Release from a PR or adjust branch protection rules.');
            } else if (e.message.includes('permission denied') || e.message.includes('Permission denied')) {
                throw new Error('Push rejected: Permission denied. Check your SSH/HTTPS credentials.');
            } else if (e.message.includes('non-fast-forward')) {
                throw new Error('Push rejected: Remote has changes not in your local branch. Pull and try again.');
            }
            throw e;
        }

        const repoSlug = getGitHubRepoSlug();
        const ghStatus = checkGhAuth();
        if (ghStatus.available && ghStatus.authenticated && repoSlug && releaseNotes) {
            info('Creating GitHub Release with notes...');
            const escapedNotes = releaseNotes.replace(/"/g, '\\"').replace(/`/g, '\\`');
            run(`gh release create "v${newVersion}" --repo "${repoSlug}" --title "v${newVersion}" --notes "${escapedNotes}"`, { silent: true, ignoreError: true });
        }

        const repoUrl = getGitHubRepoUrl();

        const lines = [
            `🎉 Release v${newVersion} Published Successfully!`,
            '',
            `Version:     ${newVersion}`,
            `Channel:     ${channel}`,
            `Tag:         v${newVersion}`,
        ];
        if (releaseNotes) {
            lines.push(`Notes:       ${releaseNotes.split('\n').length} lines`);
        }
        lines.push('');
        lines.push('📦 GitHub Actions building release...');
        if (repoUrl) {
            lines.push(`🔗 ${repoUrl}/actions`);
            lines.push(`📋 ${repoUrl}/releases`);
        }

        // Terminal columns: ANSI codes take none, most emoji take two
        const getVisualLength = (str) => {
            const stripped = str.replace(/\x1b\[[0-9;]*m/g, '');
            let len = 0;
            for (const c of stripped) {
                const cp = c.codePointAt(0);
                if (cp > 0x1F300 && cp < 0x1FBFF) {
                    len += 2;
                } else {
                    len += 1;
                }
            }
            return len;
        };
        const maxLen = Math.max(...lines.filter(l => l).map(l => getVisualLength(l))) + 4;
        const boxWidth = Math.max(maxLen, 40);

        const padLine = (content) => {
            const visLen = getVisualLength(content);
            const padding = boxWidth - visLen - 4;
            return `│  ${content}${' '.repeat(Math.max(0, padding))}  │`;
        };

        const border = '─'.repeat(boxWidth);
        console.log('');
        console.log(`┌${border}┐`);
        console.log(padLine(`${GREEN}${lines[0]}${NC}`));
        console.log(`├${border}┤`);
        // Skips the title and the empty line after it
        for (let i = 2; i < lines.length; i++) {
            if (lines[i] === '') {
                console.log(`├${border}┤`);
            } else {
                console.log(padLine(lines[i]));
            }
        }
        console.log(`└${border}┘`);
        console.log('');
    } catch (e) {
        cleanup();
        error(e.message);
    }
}

main().catch(e => {
    console.log(`${RED}✗${NC} ${e.message}`);
    process.exit(1);
});
