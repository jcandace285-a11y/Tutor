import path from "node:path";
import { fileURLToPath } from "node:url";
import express from "express";
import Anthropic from "@anthropic-ai/sdk";
import { AGENTS, buildSystemPrompt, getAgent, isWritingType } from "./agents.js";

const MODEL = "claude-opus-5-5";
const PORT = Number(process.env.PORT ?? 3000);

// Limits that keep requests small and the app predictable for kids.
const MAX_MESSAGE_CHARS = 2_000;
const MAX_NOTES_CHARS = 5_000;
const MAX_DRAFT_CHARS = 20_000;
const MAX_HISTORY_TURNS = 40;

// Reads ANTHROPIC_API_KEY (or an `ant auth login` profile) from the environment.
const client = new Anthropic();

const app = express();
app.use(express.json({ limit: "200kb" }));

const here = path.dirname(fileURLToPath(import.meta.url));
app.use(express.static(path.join(here, "..", "public")));

// The browser asks for the agent list so names, steps and greetings live in one place.
app.get("/api/agents", (_req, res) => {
  res.json(
    AGENTS.map(({ id, name, emoji, step, tagline, greeting }) => ({ id, name, emoji, step, tagline, greeting })),
  );
});

interface ChatTurn {
  role: "user" | "assistant";
  text: string;
}

function isChatTurn(value: unknown): value is ChatTurn {
  if (typeof value !== "object" || value === null) return false;
  const turn = value as Record<string, unknown>;
  return (turn.role === "user" || turn.role === "assistant") && typeof turn.text === "string";
}

function asString(value: unknown, max: number): string {
  return typeof value === "string" ? value.slice(0, max) : "";
}

// Each user turn carries a snapshot of the student's notes and draft, so the
// agent always sees the latest version without the system prompt changing.
function composeUserTurn(message: string, notes: string, draft: string): string {
  return [
    `<notes>\n${notes.trim() || "(empty)"}\n</notes>`,
    `<draft>\n${draft.trim() || "(empty)"}\n</draft>`,
    `Student says: ${message}`,
  ].join("\n\n");
}

app.post("/api/chat", async (req, res) => {
  const body = (req.body ?? {}) as Record<string, unknown>;
  const agent = getAgent(String(body.agentId ?? ""));
  const writingType = body.writingType;
  const message = asString(body.message, MAX_MESSAGE_CHARS).trim();
  const notes = asString(body.notes, MAX_NOTES_CHARS);
  const draft = asString(body.draft, MAX_DRAFT_CHARS);
  const rawHistory = Array.isArray(body.history) ? body.history : [];

  if (!agent) return void res.status(400).json({ error: "Unknown helper." });
  if (!isWritingType(writingType)) return void res.status(400).json({ error: "Pick a kind of writing first." });
  if (!message) return void res.status(400).json({ error: "Type a message first." });
  if (!rawHistory.every(isChatTurn)) return void res.status(400).json({ error: "Bad chat history." });

  // History is plain text turns kept by the browser (the agent's greeting is
  // UI-only, so the conversation sent to Claude starts at the first user turn).
  const history = (rawHistory as ChatTurn[]).slice(-MAX_HISTORY_TURNS);
  while (history.length > 0 && history[0].role !== "user") history.shift();

  const messages: Anthropic.Beta.BetaMessageParam[] = [
    ...history.map((t) => ({ role: t.role, content: t.text.slice(0, MAX_DRAFT_CHARS) })),
    { role: "user", content: composeUserTurn(message, notes, draft) },
  ];

  // Newline-delimited JSON events: {type:"text"} chunks, then {type:"done"} or {type:"error"}.
  res.setHeader("Content-Type", "application/x-ndjson; charset=utf-8");
  res.setHeader("Cache-Control", "no-cache");
  const send = (event: Record<string, unknown>) => res.write(JSON.stringify(event) + "\n");

  try {
    const stream = client.beta.messages.stream({
      model: MODEL,
      max_tokens: 16_000,
      // Short, friendly tutoring replies don't need deep reasoning; low effort keeps them fast.
      output_config: { effort: "low" },
      system: [
        { type: "text", text: buildSystemPrompt(agent, writingType), cache_control: { type: "ephemeral" } },
      ],
      messages,
      // If a safety classifier declines, the API retries on a suitable fallback model automatically.
      betas: ["server-side-fallback-2026-07-01"],
      fallbacks: "default",
    });

    stream.on("text", (text) => send({ type: "text", text }));
    const final = await stream.finalMessage();

    if (final.stop_reason === "refusal") {
      send({
        type: "text",
        text: "\n\nHmm, I can't help with that one. Let's get back to your writing! What would you like to work on?",
      });
    }
    send({ type: "done" });
  } catch (error) {
    let friendly = "Oops, something went wrong. Please try again in a moment.";
    if (error instanceof Anthropic.AuthenticationError || error instanceof Anthropic.CredentialsError) {
      friendly = "The tutor isn't set up yet (missing or invalid API key). Ask a grown-up to check the server.";
      console.error("Authentication error:", error.message);
    } else if (error instanceof Anthropic.RateLimitError) {
      friendly = "Lots of writers are busy right now! Wait a few seconds and try again.";
      console.error("Rate limited:", error.message);
    } else if (error instanceof Anthropic.APIError) {
      console.error(`API error ${error.status}:`, error.message);
    } else {
      console.error("Unexpected error:", error);
    }
    send({ type: "error", message: friendly });
  } finally {
    res.end();
  }
});

app.listen(PORT, () => {
  console.log(`Writing tutor running at http://localhost:${PORT}`);
});
