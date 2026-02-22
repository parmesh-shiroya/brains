export interface ParsedOutput {
  output: string;
  needsInput: boolean;
  question?: string;
  completed: boolean;
  error?: string;
}

interface ClaudeJsonMessage {
  type?: string;
  message?: string;
  result?: string;
  error?: string;
  is_question?: boolean;
}

const QUESTION_PATTERNS = [
  /\?\s*$/m,
  /please (respond|reply|answer|choose|select)/i,
  /which (option|approach|method)/i,
  /should (we|i)\s/i,
  /do you (want|prefer|think)/i,
  /what (would|should|do)/i,
  /waiting for (your |)input/i,
  /needs? your input/i,
];

function looksLikeQuestion(text: string): boolean {
  return QUESTION_PATTERNS.some((pattern) => pattern.test(text));
}

export function parseClaudeOutput(rawOutput: string): ParsedOutput {
  const lines = rawOutput.trim().split('\n');
  const result: ParsedOutput = {
    output: '',
    needsInput: false,
    completed: false,
  };

  const parsedMessages: ClaudeJsonMessage[] = [];

  for (const line of lines) {
    const trimmed = line.trim();
    if (!trimmed) continue;
    try {
      const parsed = JSON.parse(trimmed) as ClaudeJsonMessage;
      parsedMessages.push(parsed);
    } catch {
      result.output += (result.output ? '\n' : '') + trimmed;
    }
  }

  if (parsedMessages.length > 0) {
    const lastMessage = parsedMessages[parsedMessages.length - 1];

    if (lastMessage.type === 'error') {
      result.error = lastMessage.error || 'Unknown error';
      return result;
    }

    if (lastMessage.type === 'result') {
      result.completed = true;
      result.output = lastMessage.result || '';
      return result;
    }

    if (lastMessage.is_question) {
      result.needsInput = true;
      result.question = lastMessage.message || '';
      result.output = lastMessage.message || '';
      return result;
    }

    result.output = parsedMessages
      .filter((m) => m.message)
      .map((m) => m.message)
      .join('\n');
  }

  if (!result.needsInput && result.output && looksLikeQuestion(result.output)) {
    result.needsInput = true;
    result.question = result.output;
  }

  return result;
}
