"use strict";

// The reporter's cost line is only as good as the usage each provider call
// reports. These pin that usage is read from the response, and that a field
// the provider did not report stays null rather than reading as free.

const test = require("node:test");
const assert = require("node:assert");

const { createAiProviders, responsesUsage, claudeUsage } = require("../src/services/ai-providers");

test("Responses usage counts tokens and web searches, and leaves unreported fields null", () => {
  assert.deepStrictEqual(
    responsesUsage({ usage: { input_tokens: 10, output_tokens: 5, total_tokens: 15 }, output: [{ type: "web_search_call" }, { type: "message" }] }),
    { inputTokens: 10, outputTokens: 5, totalTokens: 15, webSearchCalls: 1 },
  );
  assert.deepStrictEqual(responsesUsage({}), { inputTokens: null, outputTokens: null, totalTokens: null, webSearchCalls: 0 });
});

test("Claude usage sums every continuation turn", () => {
  const usage = claudeUsage([
    { usage: { input_tokens: 100, output_tokens: 20, server_tool_use: { web_search_requests: 2 } } },
    { usage: { input_tokens: 150, output_tokens: 300, server_tool_use: { web_search_requests: 1 } } },
  ]);
  assert.deepStrictEqual(usage, { inputTokens: 250, outputTokens: 320, totalTokens: 570, webSearchCalls: 3 });
  assert.strictEqual(claudeUsage([{ usage: { input_tokens: 1 } }]).outputTokens, null);
});

test("generate() returns usage for Grok and Claude briefings", async () => {
  const providers = createAiProviders({
    env: {},
    clients: {
      xai: { responses: { create: async () => ({ output_text: "brief", output: [{ type: "web_search_call" }], usage: { input_tokens: 7, output_tokens: 3, total_tokens: 10 } }) } },
      anthropic: {
        messages: {
          create: async () => ({ stop_reason: "end_turn", content: [{ type: "text", text: "brief" }], usage: { input_tokens: 4, output_tokens: 6 } }),
        },
        beta: { messages: { create: async () => ({ stop_reason: "end_turn", content: [{ type: "text", text: "brief" }], usage: { input_tokens: 4, output_tokens: 6 } }) } },
      },
    },
  });
  const grok = await providers.generate({ provider: "xai", model: "grok-test", instructions: "i", input: "x" });
  assert.deepStrictEqual(grok.usage, { inputTokens: 7, outputTokens: 3, totalTokens: 10, webSearchCalls: 1 });
  const claude = await providers.generate({ provider: "anthropic", model: "claude-test", instructions: "i", input: "x" });
  assert.deepStrictEqual(claude.usage, { inputTokens: 4, outputTokens: 6, totalTokens: 10, webSearchCalls: 0 });
});
