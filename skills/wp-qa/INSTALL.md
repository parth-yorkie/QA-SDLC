# Install the wp-qa skill (any tool)

Copy **one folder** — no need to install four separate skills.

## Claude Code / Claude Desktop

```bash
mkdir -p ~/.claude/skills
cp -R /path/to/QA-SDLC/skills/wp-qa ~/.claude/skills/wp-qa
```

Restart or start a new session. Trigger with: *"Run wp-qa on https://…"*

## Cursor

```bash
mkdir -p ~/.cursor/skills
cp -R /path/to/QA-SDLC/skills/wp-qa ~/.cursor/skills/wp-qa
```

Or keep it in the repo: `.cursor/skills/wp-qa` (symlink or copy from `skills/wp-qa`).

## Engine (optional but best)

The skill works alone in **lite mode**. For automated checks (links, GTM, axe, etc.):

```bash
git clone https://github.com/parth-yorkie/QA-SDLC.git
cd QA-SDLC && npm install && npx playwright install chromium && npm link
```

Then `wp-qa --url …` works from any directory; the agent can run it when you use full mode in the skill.

## Update

Re-copy `skills/wp-qa/SKILL.md` after pulling the repo. Engine updates: `git pull && npm install` in QA-SDLC.