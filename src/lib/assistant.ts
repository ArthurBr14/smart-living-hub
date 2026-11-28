import { z } from "zod";

export const assistantMessageSchema = z.object({
  role: z.enum(["user", "assistant"]),
  content: z.string().trim().min(1).max(2000),
});

export const assistantDocumentSchema = z.object({
  name: z.string().trim().min(1).max(120),
  content: z.string().min(1).max(12000),
});

export const assistantRequestSchema = z
  .object({
    messages: z.array(assistantMessageSchema).min(1).max(24),
    document: assistantDocumentSchema.optional(),
  })
  .refine((value) => value.messages.at(-1)?.role === "user", {
    message: "A última mensagem deve ser do visitante.",
  })
  .refine(
    (value) =>
      value.messages.reduce((total, message) => total + message.content.length, 0) <= 24000,
    { message: "O histórico desta conversa ficou grande demais. Limpe a conversa para continuar." },
  );

export type AssistantRequest = z.infer<typeof assistantRequestSchema>;
export type AssistantEvent = { delta?: string; done?: boolean; error?: boolean };

export function parseAssistantEvent(block: string): AssistantEvent {
  const data = block
    .split(/\r?\n/)
    .filter((line) => line.startsWith("data:"))
    .map((line) => line.slice(5).trimStart())
    .join("\n")
    .trim();

  if (!data) return {};
  if (data === "[DONE]") return { done: true };

  try {
    const event = JSON.parse(data) as { type?: string; delta?: unknown };
    if (event.type === "response.output_text.delta" && typeof event.delta === "string") {
      return { delta: event.delta };
    }
    if (event.type === "response.completed") return { done: true };
    if (event.type === "error" || event.type === "response.failed") return { error: true };
    return {};
  } catch {
    return {};
  }
}

export async function consumeAssistantStream(response: Response, onDelta: (text: string) => void) {
  if (!response.body) throw new Error("A resposta do assistente não pôde ser lida.");
  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  let buffer = "";
  let receivedText = false;

  const consumeBlock = (block: string) => {
    const event = parseAssistantEvent(block);
    if (event.error) {
      throw new Error("O assistente não conseguiu concluir a resposta. Tente novamente.");
    }
    if (event.delta) {
      receivedText = true;
      onDelta(event.delta);
    }
    return event.done === true;
  };

  while (true) {
    const { value, done } = await reader.read();
    buffer += decoder.decode(value, { stream: !done });
    let match: RegExpExecArray | null;
    while ((match = /\r?\n\r?\n/.exec(buffer)) !== null) {
      const block = buffer.slice(0, match.index);
      buffer = buffer.slice(match.index + match[0].length);
      if (consumeBlock(block)) {
        await reader.cancel();
        return;
      }
    }
    if (done) break;
  }

  if (buffer.trim()) consumeBlock(buffer);
  if (!receivedText) throw new Error("O assistente retornou uma resposta vazia. Tente novamente.");
}
