// Local development server. On Netlify, the same chat logic runs as
// functions in netlify/functions/ instead (see netlify.toml).
import path from "node:path";
import { Readable } from "node:stream";
import { fileURLToPath } from "node:url";
import express from "express";
import { agentList, chatResponse } from "./chat.js";

const PORT = Number(process.env.PORT ?? 3000);

const app = express();
app.use(express.json({ limit: "200kb" }));

const here = path.dirname(fileURLToPath(import.meta.url));
app.use(express.static(path.join(here, "..", "public")));

app.get("/api/agents", (_req, res) => {
  res.json(agentList());
});

app.post("/api/chat", (req, res) => {
  const response = chatResponse(req.body);
  res.status(response.status);
  response.headers.forEach((value, key) => res.setHeader(key, value));
  if (!response.body) return void res.end();
  Readable.fromWeb(response.body as import("node:stream/web").ReadableStream).pipe(res);
});

app.listen(PORT, () => {
  console.log(`Writing tutor running at http://localhost:${PORT}`);
});
