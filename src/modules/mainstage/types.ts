export type { Exchange } from "../../core/db.ts";
export type Proposal =
  | { name: "direct"; text: string }
  | {
      name: "dispatch_to_subject";
      exchangeId: string;
      subjectId?: string;
      cwd?: string;
      replyTo?: string;
      newTopic?: { title: string; cwd?: string; sameProjectAs?: string };
      includePriorAnswer?: boolean;
      refs?: string[];
    }
  | {
      name: "answer_question";
      exchangeId: string;
    }
  | {
      name: "clarify_target";
      exchangeId: string;
      field: "subject" | "dependency";
    }
  | { name: "cancel_run"; exchangeId: string; subjectId: string }
  | { name: "subject_list" | "inbox_list" }
  | { name: "subject_detail"; subjectId: string };
