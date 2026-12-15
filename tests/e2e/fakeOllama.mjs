// A stand-in for Ollama in the end-to-end tests: quick, and always the same answers, so the tests
// check the app rather than a model. Runs on its own port, so a real Ollama can stay running.
import http from "node:http";

const PORT = Number(process.env.FAKE_OLLAMA_PORT ?? 11435);
const MODEL = "test-model:1b";
const cors = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "Content-Type",
  "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
};

let lastChat = null;

function json(res, body) {
  res.writeHead(200, { ...cors, "Content-Type": "application/json" });
  res.end(JSON.stringify(body));
}

// Answers in the shape the request's JSON schema asks for, like Ollama's structured output.
function structured(format, prompt) {
  if (format.properties?.translations) {
    const count = format.properties.translations.minItems;
    return { translations: Array.from({ length: count }, (_, i) => `訳${i + 1}。`) };
  }
  if (format.properties?.notes) {
    const notes = [];
    if (prompt.includes("open-ended")) notes.push({ expression: "open-ended", meaning: "答えが決まっていない", explanation: "テスト用の解説です。" });
    if (prompt.includes("watch out for")) notes.push({ expression: "watch out for", meaning: "注意する", explanation: "句動詞です。" });
    return { notes };
  }
  return {};
}

http
  .createServer((req, res) => {
    if (req.method === "OPTIONS") {
      res.writeHead(204, cors);
      return res.end();
    }
    if (req.url === "/api/tags") {
      // A model that runs on a server elsewhere is listed first, as a signed-in Ollama does.
      return json(res, {
        models: [{ name: "big-model:cloud", remote_host: "https://example.invalid", remote_model: "big-model" }, { name: MODEL }],
      });
    }
    // For tests to check what the app sent.
    if (req.url === "/last-chat") return json(res, lastChat);
    let body = "";
    req.on("data", (chunk) => (body += chunk));
    req.on("end", async () => {
      const request = body ? JSON.parse(body) : {};
      if (req.url === "/api/show") return json(res, { capabilities: ["completion"] });
      if (req.url !== "/api/chat") {
        res.writeHead(404, cors);
        return res.end();
      }
      lastChat = request;
      const prompt = request.messages?.at(-1)?.content ?? "";
      if (request.format) return json(res, { message: { role: "assistant", content: JSON.stringify(structured(request.format, prompt)) }, done: true });
      const answer = prompt.includes("Write a summary of the whole chapter") ? "章の要約です。\n- 要点1\n- 要点2" : "テストの返事です。";
      if (!request.stream) return json(res, { message: { role: "assistant", content: answer }, done: true });
      res.writeHead(200, { ...cors, "Content-Type": "application/x-ndjson" });
      for (const piece of answer.match(/.{1,4}/gs)) {
        res.write(JSON.stringify({ message: { role: "assistant", content: piece }, done: false }) + "\n");
        await new Promise((r) => setTimeout(r, 30));
      }
      res.end(JSON.stringify({ message: { role: "assistant", content: "" }, done: true }) + "\n");
    });
  })
  .listen(PORT, "127.0.0.1", () => console.log(`fake ollama on ${PORT}`));
