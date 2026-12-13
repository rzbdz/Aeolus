import { summaryLimit, type Outcome } from "../../contracts/architect.ts";

const reporting = `For a long final answer, return only {"report":"Full user-facing answer","summary":"One short conclusion for the console"}. Limit the summary to ${summaryLimit} characters. Omit tool logs, file contents and private data from the summary. Short answers can use plain text.`;
const question =
  'When you need user input, return only {"question":"Question"}';
const protocol = [
  question,
  'To delegate, return only {"delegate":{"category":"category","task":"Goal, constraints, and acceptance checks"}}\nHand off one task at a time. After you exit, Aeolus routes the task by category.',
  "If the user requests delegation and no assignment fits, ask for clarification. Otherwise, answer directly.",
].join("\n");
export function rules(instructions?: string, delegation = true) {
  return [instructions, delegation ? protocol : question, reporting]
    .filter(Boolean)
    .join("\n\n");
}
export function decode(result: string): Outcome {
  let value;
  try {
    value = JSON.parse(result);
  } catch {
    return { result };
  }
  if (!value || typeof value !== "object") return { result };
  const { question, delegate } = value;
  if (
    typeof value.report === "string" &&
    value.report.trim() &&
    typeof value.summary === "string" &&
    Object.keys(value).length === 2
  ) {
    const summary = value.summary.trim();
    return summary && Array.from(summary).length <= summaryLimit
      ? { result: value.report, summary }
      : { result: value.report };
  }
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
