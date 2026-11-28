import { describe, expect, it } from "vitest";
import {
  assistantRequestSchema,
  consumeAssistantStream,
  parseAssistantEvent,
} from "@/lib/assistant";

describe("assistant request limits", () => {
  const valid = { messages: [{ role: "user" as const, content: "Qual é o preço do McFly?" }] };

  it("accepts a normal product question", () => {
    expect(assistantRequestSchema.safeParse(valid).success).toBe(true);
  });

  it("rejects documents over 12000 characters", () => {
    const result = assistantRequestSchema.safeParse({
      ...valid,
      document: { name: "notas.txt", content: "a".repeat(12001) },
    });
    expect(result.success).toBe(false);
  });

  it("rejects histories over 24 messages", () => {
    const result = assistantRequestSchema.safeParse({
      messages: Array.from({ length: 25 }, () => valid.messages[0]),
    });
    expect(result.success).toBe(false);
  });

  it("requires the latest message to come from the visitor", () => {
    const result = assistantRequestSchema.safeParse({
      messages: [{ role: "assistant", content: "Resposta anterior" }],
    });
    expect(result.success).toBe(false);
  });
});

describe("assistant native event consumption", () => {
  it("reads only output text deltas", () => {
    expect(
      parseAssistantEvent('data: {"type":"response.output_text.delta","delta":"Olá"}'),
    ).toEqual({ delta: "Olá" });
    expect(parseAssistantEvent('data: {"type":"response.completed"}')).toEqual({ done: true });
    expect(parseAssistantEvent('data: {"type":"response.failed"}')).toEqual({ error: true });
  });

  it("joins deltas split across network chunks", async () => {
    const encoder = new TextEncoder();
    const chunks = [
      'data: {"type":"response.output_text.delta","delta":"R$ ',
      '699"}\n\ndata: {"type":"response.completed"}\n\n',
    ];
    const response = new Response(
      new ReadableStream({
        start(controller) {
          controller.enqueue(encoder.encode(chunks[0]));
          controller.enqueue(encoder.encode(chunks[1]));
          controller.close();
        },
      }),
    );
    let text = "";
    await consumeAssistantStream(response, (delta) => {
      text += delta;
    });
    expect(text).toBe("R$ 699");
  });
});
