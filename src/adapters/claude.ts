import type { ArchitectAdapter, Outcome } from "../control/harness.ts";

const protocol = [
  'When you need user input, return only {"question":"Question"}',
  'To delegate, return only {"delegate":{"category":"category","task":"Goal, constraints, and acceptance checks"}}\nHand off one task at a time. After you exit, Aeolus routes the task by category.',
  "If the user requests delegation and no assignment fits, ask for clarification. Otherwise, answer directly.",
].join("\n");
function decode(result: string): Outcome {
  let value;
  try {
    value = JSON.parse(result);
  } catch {
    return { result };
  }
  if (!value || typeof value !== "object") return { result };
  const { question, delegate } = value;
  if ("delegate" in value || "question" in value) {
    if (Object.keys(value).length === 1) {
      if (typeof question === "string" && question.trim())
        return { result, question };
      if (
        typeof delegate?.category === "string" &&
        delegate.category.trim() &&
        typeof delegate.task === "string" &&
        delegate.task.trim() &&
        Object.keys(delegate).length === 2
      )
        return { result, delegate };
    }
    return { result, error: "Invalid architect question or delegation" };
  }
  return { result };
}

const tokens = [
  "input_tokens",
  "output_tokens",
  "cache_read_input_tokens",
  "cache_creation_input_tokens",
] as const;
export const claude: ArchitectAdapter = {
  id: "claude",
  capabilities: { liveAppend: true, resume: true },
  open(spec) {
    const args = [
      "-p",
      "--verbose",
      "--input-format",
      "stream-json",
      "--output-format",
      "stream-json",
      "--replay-user-messages",
      "--permission-mode",
      "bypassPermissions",
      spec.resume ? "--resume" : "--session-id",
      spec.session,
      "--append-system-prompt",
      [spec.instructions, protocol].filter(Boolean).join("\n\n"),
    ];
    if (spec.model) args.push("--model", spec.model);
    const seen = new Set<string>();
    const totals: Record<string, number> = {};
    let context: number | undefined;
    return {
      bin: "claude",
      args,
      cancel: "SIGTERM",
      input(uuid, content) {
        return (
          JSON.stringify({
            type: "user",
            uuid,
            session_id: spec.session,
            message: { role: "user", content },
          }) + "\n"
        );
      },
      read(line) {
        let e;
        try {
          e = JSON.parse(line);
        } catch {
          return;
        }
        if (!e || (e.session_id && e.session_id !== spec.session)) return;
        if (
          e.type === "command_lifecycle" &&
          ["queued", "started", "completed", "rejected"].includes(e.state)
        )
          return { type: "receipt", id: e.command_uuid, state: e.state };
        if (e.type === "assistant" && !e.parent_tool_use_id) {
          const u = e.message?.usage;
          if (Number.isFinite(u?.input_tokens))
            context =
              u.input_tokens +
              (u.cache_read_input_tokens ?? 0) +
              (u.cache_creation_input_tokens ?? 0);
          if (Array.isArray(e.message?.content)) {
            const part = e.message.content.findLast(
              (p: any) => p?.type === "tool_use",
            );
            if (typeof part?.name === "string")
              return { type: "progress", text: part.name };
          }
        }
        if (e.type !== "result") return;
        const key = e.result_index ?? e.uuid;
        if (key !== undefined) {
          if (seen.has(key)) return;
          seen.add(key);
        }
        // Claude reports per-result usage, whereas modelUsage spans earlier results.
        for (const k of tokens)
          if (Number.isFinite(e.usage?.[k]))
            totals[k] = (totals[k] ?? 0) + e.usage[k];
        const text = typeof e.result === "string" ? e.result : "";
        const outcome = e.is_error
          ? {
              result: text,
              error:
                text ||
                e.errors?.[0] ||
                String(e.subtype || "Claude invocation failed"),
            }
          : decode(text);
        const commandIds = Array.isArray(e.user_message_uuids)
          ? e.user_message_uuids
          : e.user_message_uuid
            ? [e.user_message_uuid]
            : undefined;
        return {
          type: "reply",
          commandIds,
          outcome: {
            ...outcome,
            context,
            usage: Object.keys(totals).length ? { ...totals } : undefined,
          },
        };
      },
    };
  },
};
