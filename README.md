# Writing Workshop: a 4th grade writing tutor

A kid-friendly web app where a student writes a story, opinion piece or informative piece,
with help from five Claude-powered tutor agents. Each agent goes with one step of the writing process:

| Step | Agent | What it does |
|---|---|---|
| 1. Plan | 💡 Idea Coach | Brainstorms a topic and pulls out details (who/what/where, the five senses) |
| 2. Organize & Draft | 🗂️ Organizer | Turns notes into a beginning/middle/end plan and keeps the draft moving |
| 3. Revise | ✨ Revision Buddy | Praises one specific strength, then suggests one content improvement |
| 4. Edit: Grammar | ✏️ Grammar Guide | Capitals, punctuation, run-ons, and agreement, one pattern at a time |
| 5. Edit: Spelling | 🔤 Spelling Coach | Gives clues and spelling patterns so the student fixes words themselves |

All agents share the same rules (in `src/agents.ts`): short, warm replies in simple words; never
write the student's piece for them; stay on topic; never ask for personal details; and point a
student who seems hurt or unsafe to a trusted adult. Each agent sees the student's latest
notes and draft with every message.

## Run it

Requires Node 20+ and a Claude API key.

```bash
npm install
```

```bash
export ANTHROPIC_API_KEY=sk-ant-...   # or sign in with `ant auth login`
```

```bash
npm run dev
```

Then open http://localhost:3000.

## How it's built

- `src/agents.ts`: the five agent personas, the shared safety and teaching rules, and the
  4th grade expectations for each kind of writing.
- `src/server.ts`: an Express server. `POST /api/chat` streams the agent's reply from Claude
  (`claude-opus-5-5`, low effort for quick replies) as newline-delimited JSON.
- `public/`: plain HTML/CSS/JS front end. The student's notes, draft, current step and each
  agent's chat are saved in the browser's localStorage, so nothing is stored on the server.

If a safety check ever declines a request, the API's server-side fallback retries on another model,
and if that also declines, the student sees a gentle "let's get back to your writing" message.
