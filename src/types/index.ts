export interface ChatMessage {
  role: "system" | "user" | "assistant" | "tool";
  content: string;
  tool_call_id?: string;
  name?: string;
  tool_calls?: GrokToolCall[];
}

export interface GrokToolCall {
  id: string;
  type: "function";
  function: {
    name: string;
    arguments: string;
  };
}

export interface GrokResponseMessage {
  role: "assistant";
  content: string | null;
  tool_calls?: GrokToolCall[];
}

export interface Task {
  id: number;
  user_id: number;
  text: string;
  done: number;
  due_date: string | null;
  created_at: string;
}

export interface Reminder {
  id: number;
  user_id: number;
  text: string;
  remind_at: string;
  deliver_chat_id: number | null;
  created_by: number | null;
  source_chat_id: number | null;
  sent: number;
  created_at: string;
}

export interface UserMemory {
  id: number;
  user_id: number;
  fact: string;
  created_at: string;
}