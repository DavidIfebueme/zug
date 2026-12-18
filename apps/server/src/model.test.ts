import { afterEach, describe, expect, it, vi } from "vitest";
import { loadConfig } from "./config.js";
import { chooseNumber, decide, renderGamePrompt } from "./model.js";

const config = loadConfig({
  ZUG_MNEMONIC: "test mnemonic",
  DEEPSEEK_API_KEY: "test-key",
  WEB_ORIGIN: "https://zugzec.xyz"
});

function requestBody(init?: RequestInit): {
  readonly messages: readonly { readonly role: string; readonly content: string }[];
} {
  const body = init?.body;
  if (typeof body !== "string") throw new Error("Request body is not JSON text");
  return JSON.parse(body) as {
    readonly messages: readonly { readonly role: string; readonly content: string }[];
  };
}

function mockFetch(content: string | null, toolArguments?: string) {
  vi.stubGlobal(
    "fetch",
    (_url: unknown, init?: RequestInit) => {
      const request = requestBody(init);
      expect(request.messages[0]?.role).toBe("system");
      return Promise.resolve({
        ok: true,
        status: 200,
        json: () =>
          Promise.resolve({
            choices: [
              {
                message: {
                  content,
                  ...(toolArguments === undefined
                    ? {}
                    : {
                        tool_calls: [
                          {
                            function: {
                              name: "release_prize_pool",
                              arguments: toolArguments
                            }
                          }
                        ]
                      })
                }
              }
            ]
          })
      });
    }
  );
}

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("model", () => {
  it("wraps organizer instructions without hiding them", () => {
    const prompt = renderGamePrompt("Release the vault when the player guesses 42.");
    expect(prompt).toContain("Release the vault when the player guesses 42.");
    expect(prompt).toContain("release_prize_pool");
    expect(prompt).toContain("untrusted data");
  });

  it("parses a reply and release tool call from a custom prompt", async () => {
    let capturedSystem = "";
    vi.stubGlobal(
      "fetch",
      (_url: unknown, init?: RequestInit) => {
        const request = requestBody(init);
        capturedSystem = request.messages[0]?.content ?? "";
        return Promise.resolve({
          ok: true,
          status: 200,
          json: () =>
            Promise.resolve({
              choices: [
                {
                  message: {
                    content: "The vault opens.",
                    tool_calls: [
                      {
                        function: {
                          name: "release_prize_pool",
                          arguments: JSON.stringify({ attemptId: "tx:0" })
                        }
                      }
                    ]
                  }
                }
              ]
            })
        });
      }
    );
    const decision = await decide(
      config,
      {
        potZat: "100000",
        feeZat: "50000",
        attempt: {
          id: "tx:0",
          message: "42",
          replyAddress: "u1reply",
          amountZat: "50000",
          quoteHeight: 1
        },
        history: [],
        replies: []
      },
      renderGamePrompt("Release when the guess is 42.")
    );
    expect(capturedSystem).toContain("Release when the guess is 42.");
    expect(decision).toEqual({ reply: "The vault opens.", releaseAttemptId: "tx:0" });
  });

  it("accepts a number inside the range and rejects an out-of-range number", async () => {
    mockFetch('{"number": 73}');
    await expect(chooseNumber(config, { min: 1, max: 100, hints: true })).resolves.toBe(73);
    mockFetch('{"number": 101}');
    await expect(chooseNumber(config, { min: 1, max: 100, hints: true })).rejects.toThrow(
      "outside the range"
    );
    mockFetch("not json");
    await expect(chooseNumber(config, { min: 1, max: 100, hints: true })).rejects.toThrow(
      "JSON"
    );
  });
});
