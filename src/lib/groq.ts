export const GROQ_API_URL = "https://api.groq.com/openai/v1/chat/completions";

export interface GroqModelSpec {
  id: string;
  extra: Record<string, unknown>;
}

export const GROQ_ARTICLE_MODELS: readonly GroqModelSpec[] = [
  { id: "qwen/qwen3.8-27b", extra: { reasoning_effort: "none" } },
  { id: "openai/gpt-oss-120b", extra: { reasoning_effort: "low" } },
  { id: "openai/gpt-oss-20b", extra: { reasoning_effort: "low" } },
] as const;

export const GROQ_TITLE_MODELS: readonly GroqModelSpec[] = [
  { id: "qwen/qwen3.8-27b", extra: { reasoning_effort: "none" } },
  { id: "openai/gpt-oss-20b", extra: { reasoning_effort: "low" } },
  { id: "openai/gpt-oss-120b", extra: { reasoning_effort: "low" } },
] as const;

interface GroqOptions {
  model?: string;
  temperature?: number;
  max_tokens?: number;
  response_format?: { type: "json_object" | "text" };
}

export function getGroqKeys(): string[] {
  const explicitKeys: (string | undefined)[] = [process.env.GROQ_API_KEY];
  for (let i = 1; i <= 30; i++) {
    explicitKeys.push(process.env[`GROQ_API_KEY_${i}`]);
  }

  const envKeys = Object.keys(process.env)
    .filter((k) => k.startsWith("GROQ_API_KEY"))
    .map((k) => process.env[k]);

  const rawKeys = [...explicitKeys, ...envKeys];
  return Array.from(
    new Set(rawKeys.filter((k) => k && k.trim().length > 10 && k !== "your_groq_api_key_here"))
  ) as string[];
}

export async function callGroq(
  systemPrompt: string,
  userMessage: string,
  options: GroqOptions = {}
): Promise<string> {
  const keys = getGroqKeys();
  if (keys.length === 0) {
    throw new Error("No GROQ_API_KEY found in environment variables.");
  }

  const models = options.model
    ? [{ id: options.model, extra: {} }, ...GROQ_TITLE_MODELS.filter((m) => m.id !== options.model)]
    : GROQ_TITLE_MODELS;

  const totalBuckets = keys.length * models.length;
  const startBucket = Math.floor(Math.random() * totalBuckets);
  const maxAttempts = Math.min(12, totalBuckets);

  let lastError: Error | null = null;
  let disableResponseFormat = false;

  for (let attempt = 0; attempt < maxAttempts; attempt++) {
    const bucket = (startBucket + (attempt === 0 ? 0 : attempt * 5)) % totalBuckets;
    const apiKey = keys[bucket % keys.length];
    const modelSpec = models[Math.floor(bucket / keys.length) % models.length];

    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(), 25000);

    try {
      const payload: Record<string, unknown> = {
        model: modelSpec.id,
        messages: [
          { role: "system", content: systemPrompt },
          { role: "user", content: userMessage },
        ],
        temperature: options.temperature ?? 0.65,
        max_tokens: options.max_tokens ?? 1000,
        ...modelSpec.extra,
        ...(options.response_format && !disableResponseFormat
          ? { response_format: options.response_format }
          : {}),
      };

      const response = await fetch(GROQ_API_URL, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${apiKey}`,
        },
        body: JSON.stringify(payload),
        signal: controller.signal,
      });

      if (!response.ok) {
        const errorText = await response.text().catch(() => "");
        if (response.status === 400 && options.response_format && !disableResponseFormat) {
          disableResponseFormat = true;
        }
        throw new Error(
          `Groq API error (${modelSpec.id}): ${response.status} ${response.statusText} ${errorText.slice(0, 200)}`
        );
      }

      const data = await response.json();
      const content = data?.choices?.[0]?.message?.content;
      if (!content) {
        throw new Error(`Empty content returned from Groq API (${modelSpec.id}).`);
      }
      return content;
    } catch (err: any) {
      lastError = err;
      console.error(`Groq key ...${apiKey.slice(-4)} (${modelSpec.id}) failed: ${err.message}`);
    } finally {
      clearTimeout(timeoutId);
    }
  }

  throw lastError || new Error("All Groq keys failed.");
}
