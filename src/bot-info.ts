let botUsername = "";
let botId = 0;

export function setBotInfo(username: string, id: number): void {
  botUsername = username;
  botId = id;
}

export function getBotUsername(): string {
  return botUsername;
}

export function getBotId(): number {
  return botId;
}