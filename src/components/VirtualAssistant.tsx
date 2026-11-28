import { useEffect, useRef, useState } from "react";
import type { ChatStatus } from "ai";
import { FileText, MessageCircle, Paperclip, RotateCcw, X } from "lucide-react";
import nexaMark from "@/assets/nexa-mark.svg";
import {
  Conversation,
  ConversationContent,
  ConversationEmptyState,
  ConversationScrollButton,
} from "@/components/ai-elements/conversation";
import { Message, MessageContent, MessageResponse } from "@/components/ai-elements/message";
import {
  PromptInput,
  PromptInputButton,
  PromptInputFooter,
  PromptInputHeader,
  PromptInputSubmit,
  PromptInputTextarea,
  PromptInputTools,
  usePromptInputAttachments,
  type PromptInputMessage,
} from "@/components/ai-elements/prompt-input";
import { Shimmer } from "@/components/ai-elements/shimmer";
import { Button } from "@/components/ui/button";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { consumeAssistantStream } from "@/lib/assistant";

type ChatMessage = {
  id: string;
  role: "user" | "assistant";
  parts: [{ type: "text"; text: string }];
};

type ActiveDocument = { name: string; content: string };

const suggestions = [
  "Qual produto combina com minha mesa?",
  "Compare os preços da pré-venda",
  "Como faço uma reserva?",
];

function AttachmentList() {
  const attachments = usePromptInputAttachments();
  if (attachments.files.length === 0) return null;
  return (
    <PromptInputHeader className="assistant-attachments">
      {attachments.files.map((file) => (
        <span className="assistant-attachment" key={file.id}>
          <FileText aria-hidden="true" />
          <span>{file.filename ?? "Documento"}</span>
          <PromptInputButton
            aria-label={`Remover ${file.filename ?? "documento"}`}
            size="icon-xs"
            onClick={() => attachments.remove(file.id)}
          >
            <X />
          </PromptInputButton>
        </span>
      ))}
    </PromptInputHeader>
  );
}

function AttachButton() {
  const attachments = usePromptInputAttachments();
  return (
    <PromptInputButton
      aria-label="Enviar documento de texto"
      size="icon-sm"
      onClick={attachments.openFileDialog}
    >
      <Paperclip />
    </PromptInputButton>
  );
}

async function readDocument(file: PromptInputMessage["files"][number]): Promise<ActiveDocument> {
  const response = await fetch(file.url);
  const content = (await response.text()).trim();
  if (!content) throw new Error("O documento está vazio.");
  if (content.length > 12000)
    throw new Error("Use um documento de texto com até 12.000 caracteres.");
  return { name: file.filename ?? "documento.txt", content };
}

export function VirtualAssistant() {
  const [open, setOpen] = useState(false);
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [status, setStatus] = useState<ChatStatus>("ready");
  const [error, setError] = useState("");
  const [activeDocument, setActiveDocument] = useState<ActiveDocument | null>(null);
  const abortRef = useRef<AbortController | null>(null);
  const textareaRef = useRef<HTMLTextAreaElement | null>(null);
  const busy = status === "submitted" || status === "streaming";

  useEffect(() => {
    if (!open) return;
    const frame = requestAnimationFrame(() => textareaRef.current?.focus());
    return () => cancelAnimationFrame(frame);
  }, [open, status]);

  useEffect(() => () => abortRef.current?.abort(), []);

  const updateAssistant = (id: string, delta: string) => {
    setMessages((current) =>
      current.map((message) => {
        if (message.id !== id) return message;
        const previous = message.parts[0].text;
        return { ...message, parts: [{ type: "text", text: previous + delta }] };
      }),
    );
  };

  async function sendMessage(input: PromptInputMessage) {
    if (busy) return;
    const text = input.text.trim();
    if (!text && input.files.length === 0 && !activeDocument) return;

    setError("");
    const outgoingText =
      text || "Analise o documento enviado e destaque as informações principais.";
    const userMessage: ChatMessage = {
      id: crypto.randomUUID(),
      role: "user",
      parts: [{ type: "text", text: outgoingText }],
    };
    const assistantId = crypto.randomUUID();
    const assistantMessage: ChatMessage = {
      id: assistantId,
      role: "assistant",
      parts: [{ type: "text", text: "" }],
    };
    const requestMessages = [...messages, userMessage];
    setMessages([...requestMessages, assistantMessage]);
    setStatus("submitted");

    const controller = new AbortController();
    abortRef.current = controller;

    try {
      const uploadedDocument = input.files[0] ? await readDocument(input.files[0]) : null;
      const documentForRequest = uploadedDocument ?? activeDocument;
      if (uploadedDocument) setActiveDocument(uploadedDocument);

      const response = await fetch(`${import.meta.env.BASE_URL}api/assistant`, {
        method: "POST",
        headers: { "Content-Type": "application/json", Accept: "text/event-stream" },
        signal: controller.signal,
        body: JSON.stringify({
          messages: requestMessages.map((message) => ({
            role: message.role,
            content: message.parts[0].text,
          })),
          ...(documentForRequest ? { document: documentForRequest } : {}),
        }),
      });

      if (!response.ok) {
        let message = "O assistente está indisponível no momento. Tente novamente.";
        try {
          const payload = (await response.json()) as { error?: string };
          if (payload.error) message = payload.error;
        } catch {
          // A static host can return HTML instead of the assistant endpoint.
        }
        throw new Error(message);
      }

      setStatus("streaming");
      await consumeAssistantStream(response, (delta) => updateAssistant(assistantId, delta));
      setStatus("ready");
    } catch (caught) {
      if (controller.signal.aborted) {
        setMessages((current) =>
          current.filter(
            (message) => message.id !== assistantId || message.parts[0].text.length > 0,
          ),
        );
        setStatus("ready");
      } else {
        setMessages((current) =>
          current.filter(
            (message) => message.id !== assistantId || message.parts[0].text.length > 0,
          ),
        );
        setError(
          caught instanceof Error ? caught.message : "Não foi possível responder. Tente novamente.",
        );
        setStatus("error");
      }
    } finally {
      abortRef.current = null;
    }
  }

  const stop = () => {
    abortRef.current?.abort();
    setStatus("ready");
  };

  const clearConversation = () => {
    abortRef.current?.abort();
    setMessages([]);
    setActiveDocument(null);
    setError("");
    setStatus("ready");
  };

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <Button
          className="assistant-launcher"
          aria-label="Abrir assistente virtual NEXA"
          aria-expanded={open}
        >
          <img src={nexaMark} alt="" width="34" height="34" />
          <span>
            <strong>Fale com a NEXA</strong>
            <small>Assistente virtual</small>
          </span>
          <MessageCircle aria-hidden="true" />
        </Button>
      </PopoverTrigger>
      <PopoverContent
        side="top"
        align="end"
        sideOffset={14}
        collisionPadding={12}
        className="assistant-popover"
        onOpenAutoFocus={(event) => {
          event.preventDefault();
          textareaRef.current?.focus();
        }}
      >
        <header className="assistant-header">
          <img src={nexaMark} alt="NEXA" width="40" height="40" />
          <div>
            <strong>NEXA</strong>
            <span>
              <i /> Assistente NEXTLAB
            </span>
          </div>
          <Button
            variant="ghost"
            size="icon-sm"
            onClick={clearConversation}
            aria-label="Limpar conversa"
            title="Limpar conversa"
          >
            <RotateCcw />
          </Button>
        </header>

        <Conversation className="assistant-conversation">
          <ConversationContent className="assistant-messages">
            {messages.length === 0 ? (
              <ConversationEmptyState
                className="assistant-empty"
                icon={<img src={nexaMark} alt="" width="56" height="56" />}
                title="Olá! Eu sou a NEXA."
                description="Posso ajudar você a conhecer os conceitos, comparar preços e entender a pré-venda."
              >
                <div className="assistant-suggestions">
                  {suggestions.map((suggestion) => (
                    <Button
                      key={suggestion}
                      variant="outline"
                      size="sm"
                      onClick={() => void sendMessage({ text: suggestion, files: [] })}
                    >
                      {suggestion}
                    </Button>
                  ))}
                </div>
              </ConversationEmptyState>
            ) : (
              messages.map((message) => {
                const text = message.parts[0].text;
                if (!text && message.role === "assistant" && status === "submitted") {
                  return (
                    <Shimmer key={message.id} className="assistant-thinking">
                      Pensando na melhor resposta...
                    </Shimmer>
                  );
                }
                if (!text) return null;
                return (
                  <Message from={message.role} key={message.id} className="assistant-message">
                    <MessageContent className="assistant-message-content">
                      <MessageResponse
                        isAnimating={
                          message.role === "assistant" &&
                          status === "streaming" &&
                          message.id === messages.at(-1)?.id
                        }
                      >
                        {text}
                      </MessageResponse>
                    </MessageContent>
                  </Message>
                );
              })
            )}
          </ConversationContent>
          <ConversationScrollButton aria-label="Ir para a mensagem mais recente" />
        </Conversation>

        <footer className="assistant-composer">
          {activeDocument && (
            <div className="assistant-document">
              <FileText aria-hidden="true" />
              <div>
                <strong>{activeDocument.name}</strong>
                <span>Documento ativo nesta conversa</span>
              </div>
              <Button
                variant="ghost"
                size="icon-sm"
                aria-label="Remover documento ativo"
                onClick={() => setActiveDocument(null)}
              >
                <X />
              </Button>
              <details>
                <summary>Visualizar trecho</summary>
                <pre>{activeDocument.content.slice(0, 1200)}</pre>
              </details>
            </div>
          )}
          {error && (
            <p className="assistant-error" role="alert">
              {error}
            </p>
          )}
          <PromptInput
            accept=".txt,.md,.csv,text/plain,text/markdown,text/csv"
            maxFiles={1}
            maxFileSize={20000}
            onError={(issue) =>
              setError(
                issue.code === "max_file_size"
                  ? "Use um arquivo de até 20 KB."
                  : "Envie apenas um arquivo TXT, MD ou CSV.",
              )
            }
            onSubmit={(input) => {
              void sendMessage(input);
            }}
          >
            <AttachmentList />
            <PromptInputTextarea
              ref={textareaRef}
              name="message"
              aria-label="Mensagem para a NEXA"
              placeholder="Pergunte sobre produtos, preços ou pré-venda..."
              maxLength={2000}
              rows={2}
            />
            <PromptInputFooter>
              <PromptInputTools>
                <AttachButton />
              </PromptInputTools>
              <PromptInputSubmit
                status={status}
                onStop={stop}
                aria-label={busy ? "Interromper resposta" : "Enviar pergunta"}
              />
            </PromptInputFooter>
          </PromptInput>
          <p className="assistant-privacy">
            A conversa não é salva. Evite enviar dados pessoais. A IA pode cometer erros.
          </p>
        </footer>
      </PopoverContent>
    </Popover>
  );
}
