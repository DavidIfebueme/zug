import { useEffect, useState } from "react";

interface PromptBody {
  readonly system?: string;
}

export function usePrompt(): string | null {
  const [prompt, setPrompt] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    const load = async (): Promise<void> => {
      try {
        const response = await fetch("/api/prompt", { cache: "no-store" });
        if (!response.ok) return;
        const body = (await response.json()) as PromptBody;
        if (active && typeof body.system === "string") setPrompt(body.system);
      } catch {
        return;
      }
    };
    void load();
    return () => {
      active = false;
    };
  }, []);

  return prompt;
}
