from __future__ import annotations

from aiogram.types import KeyboardButton, ReplyKeyboardMarkup, ReplyKeyboardRemove

from bot.constants import CALC_AUX, MENU_BUTTONS
from bot.services.currency_keyboard import PAIR_DEFINITIONS, format_pair_button


def _kb(*rows: list[str], resize: bool = True) -> ReplyKeyboardMarkup:
    return ReplyKeyboardMarkup(
        keyboard=[[KeyboardButton(text=label) for label in row] for row in rows],
        resize_keyboard=resize,
        is_persistent=True,
    )


def main_menu_keyboard() -> ReplyKeyboardMarkup:
    b = MENU_BUTTONS
    return _kb(
        [b["IKEA"], b["DIGEST"]],
        [b["TASKS"], b["REMINDERS"]],
        [b["NOTES"], b["CALC"]],
        [b["TRANSLATE"], b["PEOPLE"]],
        [b["HIDE"]],
    )


def section_keyboard() -> ReplyKeyboardMarkup:
    return _kb([MENU_BUTTONS["BACK"]])


def tasks_section_keyboard() -> ReplyKeyboardMarkup:
    return _kb([MENU_BUTTONS["ADD_TASK"]], [MENU_BUTTONS["BACK"]])


def reminders_section_keyboard() -> ReplyKeyboardMarkup:
    return _kb([MENU_BUTTONS["ADD_REMINDER"]], [MENU_BUTTONS["BACK"]])


def notes_section_keyboard() -> ReplyKeyboardMarkup:
    return _kb([MENU_BUTTONS["ADD_NOTE"], MENU_BUTTONS["DEL_NOTE"]], [MENU_BUTTONS["BACK"]])


def currency_pairs_keyboard() -> ReplyKeyboardMarkup:
    rows: list[list[str]] = []
    for i in range(0, len(PAIR_DEFINITIONS), 2):
        row = [format_pair_button(PAIR_DEFINITIONS[i][0], PAIR_DEFINITIONS[i][1])]
        if i + 1 < len(PAIR_DEFINITIONS):
            row.append(format_pair_button(PAIR_DEFINITIONS[i + 1][0], PAIR_DEFINITIONS[i + 1][1]))
        rows.append(row)
    rows.append([CALC_AUX["RATES"], CALC_AUX["MATH"]])
    rows.append([MENU_BUTTONS["BACK"]])
    return _kb(*rows)


def currency_amount_keyboard() -> ReplyKeyboardMarkup:
    return _kb(
        ["50", "100", "500"],
        ["1000", "5000"],
        [CALC_AUX["PAIRS"], CALC_AUX["RATES"]],
        [MENU_BUTTONS["BACK"]],
    )


def calc_math_keyboard() -> ReplyKeyboardMarkup:
    return _kb(
        [CALC_AUX["PAIRS"], CALC_AUX["RATES"]],
        [MENU_BUTTONS["BACK"]],
    )


def hide_keyboard() -> ReplyKeyboardRemove:
    return ReplyKeyboardRemove()