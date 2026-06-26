import type { Bot, Context } from "grammy";
import * as people from "../services/people.js";

export function registerPeopleCommands(bot: Bot<Context>): void {
  bot.command("profile", async (ctx) => {
    if (!ctx.from) return;
    people.syncPersonFromContext(ctx);
    const person = people.getPerson(ctx.from.id)!;
    const facts = people.getPersonFacts(ctx.from.id);
    await ctx.reply(people.formatPersonProfile(person, facts));
  });

  bot.command("people", async (ctx) => {
    const list = people.listPeople();
    await ctx.reply(`👥 Известные люди:\n\n${people.formatPeopleList(list)}`);
  });

  bot.command("learn", async (ctx, next) => {
    const input = ctx.match?.trim() ?? "";
    if (!input.toLowerCase().startsWith("person ")) {
      await next();
      return;
    }

    if (!ctx.from) return;

    const content = input.slice(7).trim();
    const parsed = people.parsePersonLearnContent(content);
    const targetId = people.resolvePersonTarget(ctx, parsed.targetHint);

    if (!targetId) {
      await ctx.reply(
        "Не нашёл человека. Примеры:\n" +
          "/learn person @omninimo Саша, владелец Grandis Group\n" +
          "/learn person меня роль: основатель\n" +
          "/learn person 7522239736 имя: Саша"
      );
      return;
    }

    people.syncPersonFromContext(ctx);
    const updated = people.applyPersonInfo(targetId, parsed.info, ctx.from.id);
    const facts = people.getPersonFacts(targetId);

    await ctx.reply(
      `👤 Выучил человека:\n\n${people.formatPersonProfile(updated, facts.slice(0, 5))}`
    );
  });
}

export async function handlePersonPhrases(ctx: Context, prompt: string): Promise<boolean> {
  if (!ctx.from) return false;

  people.syncPersonFromContext(ctx);

  if (people.looksLikeWhoAmI(prompt)) {
    const person = people.getPerson(ctx.from.id)!;
    const facts = people.getPersonFacts(ctx.from.id);
    await ctx.reply(people.formatPersonProfile(person, facts));
    return true;
  }

  if (people.looksLikeListPeople(prompt)) {
    const list = people.listPeople();
    await ctx.reply(`👥 Известные люди:\n\n${people.formatPeopleList(list)}`);
    return true;
  }

  const teach = people.tryParsePersonTeachFromText(prompt);
  if (teach) {
    const targetId = people.resolvePersonTarget(ctx, teach.targetHint);
    if (!targetId) {
      await ctx.reply("Не понял, о ком речь. Укажи @username или ответь на сообщение человека.");
      return true;
    }
    const updated = people.applyPersonInfo(targetId, teach.info, ctx.from.id);
    const facts = people.getPersonFacts(targetId);
    await ctx.reply(`👤 Запомнил:\n\n${people.formatPersonProfile(updated, facts.slice(0, 5))}`);
    return true;
  }

  return false;
}