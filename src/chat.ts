// The tutor's chat logic, written with standard web Request/Response types so
// the same code runs in the local Express server and in Netlify Functions.
import Anthropic from "@anthropic-ai/sdk";
import { AGENTS, buildSystemPrompt, getAgent, isWritingType } from "./agents.js";

const MODEL = "claude-opus-5-5";

// Limits that keep requests small and the app predictable for kids.
const MAX_MESSAGE_CHARS = 2_000;
const MAX_NOTES_CHARS = 5_000;
const MAX_DRAFT_CHARS = 20_000;
const MAX_HISTORY_TURNS = 40;

// Reads ANTHROPIC_API_KEY (or an `ant auth login` profile) from the environment.
// Created on first use so a missing key shows up as a friendly chat message.
let client: Anthropic | undefined;
function getClient(): Anthropic {
  client ??= new Anthropic();
  return client;
}

// The browser asks for the agent list so names, steps and greetings live in one place.
export function agentList() {
  return AGENTS.map(({ id, name, emoji, step, tagline, greeting }) => ({ id, name, emoji, step, tagline, greeting }));
}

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

function badRequest(error: string): Response {
  return Response.json({ error }, { status: 400 });
}

// Returns a streaming response of newline-delimited JSON events:
// {type:"text"} chunks, then {type:"done"} or {type:"error"}.
export function chatResponse(rawBody: unknown): Response {
  const body = (typeof rawBody === "object" && rawBody !== null ? rawBody : {}) as Record<string, unknown>;
  const agent = getAgent(String(body.agentId ?? ""));
  const writingType = body.writingType;
  const message = asString(body.message, MAX_MESSAGE_CHARS).trim();
  const notes = asString(body.notes, MAX_NOTES_CHARS);
  const draft = asString(body.draft, MAX_DRAFT_CHARS);
  const rawHistory = Array.isArray(body.history) ? body.history : [];

  if (!agent) return badRequest("Unknown helper.");
  if (!isWritingType(writingType)) return badRequest("Pick a kind of writing first.");
  if (!message) return badRequest("Type a message first.");
  if (!rawHistory.every(isChatTurn)) return badRequest("Bad chat history.");

  // History is plain text turns kept by the browser (the agent's greeting is
  // UI-only, so the conversation sent to Claude starts at the first user turn).
  const history = (rawHistory as ChatTurn[]).slice(-MAX_HISTORY_TURNS);
  while (history.length > 0 && history[0].role !== "user") history.shift();

  const messages: Anthropic.Beta.BetaMessageParam[] = [
    ...history.map((t) => ({ role: t.role, content: t.text.slice(0, MAX_DRAFT_CHARS) })),
    { role: "user", content: composeUserTurn(message, notes, draft) },
  ];

  const encoder = new TextEncoder();
  const output = new ReadableStream<Uint8Array>({
    async start(controller) {
      const send = (event: Record<string, unknown>) => controller.enqueue(encoder.encode(JSON.stringify(event) + "\n"));
      try {
        const stream = getClient().beta.messages.stream({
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
        controller.close();
      }
    },
  });

  return new Response(output, {
    headers: { "Content-Type": "application/x-ndjson; charset=utf-8", "Cache-Control": "no-cache" },
  });
}
