export type { Exchange } from "../../core/db.ts";
export type Proposal =
  | { name: "direct"; text: string }
  | {
      name: "dispatch_to_subject";
      exchangeId: string;
      subjectId?: string;
      newTopic?: { title: string; cwd?: string };
      includePriorAnswer?: boolean;
      refs?: string[];
    }
  | {
      name: "answer_question";
      exchangeId: string;
      questionId: string;
      answer?: string;
    }
  | { name: "cancel_run"; exchangeId: string; subjectId: string }
  | { name: "subject_list" | "inbox_list" }
  | { name: "subject_detail"; subjectId: string };
