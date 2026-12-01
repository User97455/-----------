#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""
VERTEX (Megatextile) - Telegram Bot с Mini App
===============================================
Бот для магазина премиальных мебельных тканей из Китая и Турции.
Внутри встроен Telegram Mini App (Web App) с каталогом, свайпом фото,
оформлением заказов и панелью управления для администраторов.

Работает автономно без сторонних зависимостей (стандартная библиотека Python 3).
"""

import sys
import os
import json
import time
import html
import urllib.request
import urllib.error
import urllib.parse
from typing import Dict, Any, List, Optional

# ==================== КОНФИГУРАЦИЯ БОТА ====================
BOT_TOKEN = os.getenv("BOT_TOKEN", "9161284109:AAE8SUu044PLoFJLGirCWhTqAzlptuAlvk0")

# URL вашего опубликованного сайта (GitHub Pages):
WEB_APP_URL = os.getenv("WEB_APP_URL", "https://user97455.github.io/-----------/?v=2.3")

# URL базы данных Supabase и Anon Key:
SUPABASE_URL = "https://kprtyjclotfyeldopfyc.supabase.co"
SUPABASE_ANON_KEY = "sb_publishable_2ZEud2o7XD3xuvrWqX7Zpg_bMyPIqDr"

# Контакты менеджера:
MANAGER_PHONE = "+7 (928) 882-30-54"
MANAGER_WHATSAPP = "https://wa.me/79288823054"
MANAGER_TELEGRAM = "https://t.me/userr9745"
MANAGER_TG_USERNAME = "@userr9745"

API_BASE = f"https://api.telegram.org/bot{BOT_TOKEN}"


def telegram_api(method: str, data: Optional[Dict[str, Any]] = None, retries: int = 3) -> Optional[Dict[str, Any]]:
    """Выполняет запрос к Telegram Bot API с повторами при сетевых сбоях."""
    url = f"{API_BASE}/{method}"
    headers = {
        "Content-Type": "application/json",
        "User-Agent": "Mozilla/5.0 (VertexBot/2.0)",
        "Connection": "close"
    }
    payload = json.dumps(data or {}).encode("utf-8")
    max_attempts = 1 if method == "getUpdates" else max(1, retries)

    for attempt in range(max_attempts):
        req = urllib.request.Request(url, data=payload, headers=headers)
        try:
            with urllib.request.urlopen(req, timeout=35) as response:
                return json.loads(response.read().decode("utf-8"))
        except urllib.error.HTTPError as e:
            err_body = e.read().decode("utf-8")
            print(f"[API Error] {method}: {e.code} - {err_body}", file=sys.stderr)
            return None
        except Exception as e:
            print(f"[Network Error] {method} (attempt {attempt + 1}/{max_attempts}): {e}", file=sys.stderr)
            if attempt + 1 < max_attempts:
                time.sleep(1)
    return None


def setup_menu_button():
    """Устанавливает постоянную кнопку 'Каталог тканей' в левом нижнем углу чата."""
    data = {
        "menu_button": {
            "type": "web_app",
            "text": "🧵 Каталог тканей",
            "web_app": {"url": WEB_APP_URL}
        }
    }
    telegram_api("setChatMenuButton", data)


def set_bot_avatar(photo_path: str) -> bool:
    """Устанавливает аватарку бота через Telegram Bot API (setMyProfilePhoto)."""
    if not os.path.exists(photo_path):
        return False
    url = f"{API_BASE}/setMyProfilePhoto"
    boundary = "----WebKitFormBoundary7MA4YWxkTrZu0gW"
    headers = {
        "Content-Type": f"multipart/form-data; boundary={boundary}",
        "User-Agent": "Mozilla/5.0 (VertexBot/2.0)"
    }
    try:
        with open(photo_path, "rb") as f:
            photo_bytes = f.read()

        body = []
        photo_json = json.dumps({"type": "static", "photo": "attach://bot_avatar"})
        body.append(f"--{boundary}".encode())
        body.append(b'Content-Disposition: form-data; name="photo"\r\n')
        body.append(photo_json.encode("utf-8"))

        body.append(f"--{boundary}".encode())
        body.append(b'Content-Disposition: form-data; name="bot_avatar"; filename="avatar.jpg"\r\nContent-Type: image/jpeg\r\n')
        body.append(photo_bytes)
        body.append(f"--{boundary}--\r\n".encode())

        payload = b"\r\n".join(body)
        req = urllib.request.Request(url, data=payload, headers=headers)
        with urllib.request.urlopen(req, timeout=15) as resp:
            data = json.loads(resp.read().decode("utf-8"))
            return bool(data and data.get("ok"))
    except Exception as e:
        print(f"Error setting bot avatar: {e}")
        return False


def setup_bot_profile():
    """Настраивает кнопку меню, аватарку и описание бота перед стартом."""
    setup_menu_button()

    # Установка описания бота в разделе «Что умеет этот бот?»
    telegram_api("setMyDescription", {
        "description": (
            "🧵 VERTEX (Megatextile) — Премиальные мебельные ткани из Китая и Турции 🇨🇳 🇹🇷\n"
            "Доставка по всему Кавказу (рулоны и нарезка от 1 метра).\n\n"
            "📲 КАК ПЕРЕЙТИ В МИНИ-ПРИЛОЖЕНИЕ:\n"
            "Нажмите на кнопку «🧵 Каталог тканей» в левом нижнем углу экрана (слева от строки ввода сообщения) ↙️ — каталог откроется сразу!\n\n"
            "Также можете нажать «Старт» для связи с менеджером (@userr9745) и быстрого доступа к каталогу."
        )
    })
    telegram_api("setMyShortDescription", {
        "short_description": "Салон тканей VERTEX. Чтобы открыть каталог, нажмите кнопку «🧵 Каталог тканей» слева внизу ↙️"
    })

    # Установка фотографии с фона приложения на аватарку
    avatar_file = "bg_avatar_square.jpg" if os.path.exists("bg_avatar_square.jpg") else "background.jpg"
    if os.path.exists(avatar_file):
        set_bot_avatar(avatar_file)


def send_telegram_photo(chat_id: int, photo_path: str, caption: str, reply_markup: Optional[Dict[str, Any]] = None, reply_to_message_id: Optional[int] = None) -> bool:
    """Отправляет фотографию с подписью и кнопками (поддерживает ответ на сообщение)."""
    if not os.path.exists(photo_path):
        return False
    url = f"{API_BASE}/sendPhoto"
    boundary = "----WebKitFormBoundary7MA4YWxkTrZu0gW"
    headers = {
        "Content-Type": f"multipart/form-data; boundary={boundary}",
        "User-Agent": "Mozilla/5.0 (VertexBot/2.0)"
    }
    try:
        with open(photo_path, "rb") as f:
            photo_bytes = f.read()

        body = []
        body.append(f"--{boundary}".encode())
        body.append(b'Content-Disposition: form-data; name="chat_id"\r\n')
        body.append(str(chat_id).encode())

        if reply_to_message_id:
            body.append(f"--{boundary}".encode())
            body.append(b'Content-Disposition: form-data; name="reply_to_message_id"\r\n')
            body.append(str(reply_to_message_id).encode())

        body.append(f"--{boundary}".encode())
        body.append(b'Content-Disposition: form-data; name="caption"\r\n')
        body.append(caption.encode("utf-8"))

        body.append(f"--{boundary}".encode())
        body.append(b'Content-Disposition: form-data; name="parse_mode"\r\n')
        body.append(b"HTML")

        if reply_markup:
            body.append(f"--{boundary}".encode())
            body.append(b'Content-Disposition: form-data; name="reply_markup"\r\n')
            body.append(json.dumps(reply_markup).encode("utf-8"))

        body.append(f"--{boundary}".encode())
        body.append(b'Content-Disposition: form-data; name="photo"; filename="background.jpg"\r\nContent-Type: image/jpeg\r\n')
        body.append(photo_bytes)
        body.append(f"--{boundary}--\r\n".encode())

        payload = b"\r\n".join(body)
        req = urllib.request.Request(url, data=payload, headers=headers)
        with urllib.request.urlopen(req, timeout=20) as resp:
            data = json.loads(resp.read().decode("utf-8"))
            return bool(data and data.get("ok"))
    except Exception as e:
        print(f"Error sending photo: {e}")
        return False


def get_telegram_admins() -> List[str]:
    """Загружает список Telegram-администраторов из Supabase."""
    url = f"{SUPABASE_URL}/rest/v1/site_settings?key=eq.telegram_admins&select=value"
    headers = {"apikey": SUPABASE_ANON_KEY}
    req = urllib.request.Request(url, headers=headers)
    try:
        with urllib.request.urlopen(req, timeout=10) as resp:
            data = json.loads(resp.read().decode("utf-8"))
            if data and len(data) > 0:
                raw_val = data[0].get("value", "[]")
                return json.loads(raw_val)
    except Exception as e:
        print(f"Error fetching tg admins: {e}")
    return ["User97455", "userr9745"]


def save_telegram_admin(username: str) -> bool:
    """Добавляет нового Telegram-администратора в Supabase."""
    clean_username = username.strip().replace("@", "")
    current_admins = get_telegram_admins()
    if clean_username.lower() not in [a.lower() for a in current_admins]:
        current_admins.append(clean_username)
    url = f"{SUPABASE_URL}/rest/v1/site_settings"
    headers = {
        "apikey": SUPABASE_ANON_KEY,
        "Content-Type": "application/json",
        "Prefer": "resolution=merge-duplicates"
    }
    payload = json.dumps({"key": "telegram_admins", "value": json.dumps(current_admins)}).encode("utf-8")
    req = urllib.request.Request(url, data=payload, headers=headers, method="POST")
    try:
        with urllib.request.urlopen(req, timeout=10) as resp:
            return resp.status in (200, 201, 204)
    except Exception as e:
        print(f"Error saving tg admin: {e}")
        return False


def get_catalog_reply_keyboard() -> Dict[str, Any]:
    """Возвращает постоянную нижнюю клавиатуру с одной большой кнопкой каталога посередине."""
    return {
        "keyboard": [
            [
                {
                    "text": "🧵 КАТАЛОГ ТКАНЕЙ",
                    "web_app": {"url": WEB_APP_URL}
                }
            ]
        ],
        "resize_keyboard": True,
        "is_persistent": True,
        "input_field_placeholder": "Нажмите кнопку «🧵 КАТАЛОГ ТКАНЕЙ» 👇"
    }


def send_welcome_message(chat_id: int, user_info: Dict[str, Any], reply_to_message_id: Optional[int] = None):
    """Отправляет приветственное сообщение и устанавливает одну большую кнопку каталога внизу."""
    first_name = html.escape(user_info.get("first_name") or "друг")
    username = (user_info.get("username") or "").lower()
    admins = [a.lower() for a in get_telegram_admins()]
    is_admin = bool(username and username in admins)

    text = (
        f"Здравствуйте, <b>{first_name}</b>! ✨ Рады приветствовать вас!\n\n"
        f"Добро пожаловать в салон мебельных тканей <b>VERTEX (Megatextile)</b>.\n"
        f"Прямые оптово-розничные поставки из <b>Китая и Турции</b> 🇨🇳 🇹🇷\n\n"
        f"━━━━━━━━━━━━━━━━━━━━━\n"
        f"📲 <b>ИНТЕРАКТИВНОЕ МИНИ-ПРИЛОЖЕНИЕ:</b>\n"
        f"Весь наш каталог открывается прямо внутри Telegram в 1 клик:\n\n"
        f"▫️ <b>Свайп фото:</b> листайте фотографии тканей пальцем влево и вправо\n"
        f"▫️ <b>Коллекции:</b> Велюр, Жаккард, Шенилл, Рогожка, Кожа, Однотонка, Пано\n"
        f"▫️ <b>Доставка:</b> по всему Кавказу (в рулонах и нарезкой от 1 метра)\n"
        f"▫️ <b>Быстрый заказ:</b> напрямую в Telegram (@userr9745) или WhatsApp\n"
        f"▫️ <b>Телефон:</b> {MANAGER_PHONE}"
    )

    admin_badge = "\n\n⭐️ <i>Вы авторизованы как администратор. Вам доступно редактирование каталога!</i>" if is_admin else ""
    text += admin_badge

    admin_url = f"{WEB_APP_URL}&view=admin" if "?" in WEB_APP_URL else f"{WEB_APP_URL}?view=admin"
    share_admin_url = f"{WEB_APP_URL}&admin_key=1q1a1z+++A" if "?" in WEB_APP_URL else f"{WEB_APP_URL}?admin_key=1q1a1z+++A"

    inline_keyboard = [
        [
            {
                "text": "💬 Заказать в Telegram (@userr9745)",
                "url": MANAGER_TELEGRAM
            }
        ],
        [
            {
                "text": "💬 Заказать в WhatsApp",
                "url": MANAGER_WHATSAPP
            }
        ]
    ]

    if is_admin:
        inline_keyboard.append([
            {
                "text": "⚙️ Панель управления (Админ)",
                "web_app": {"url": admin_url}
            },
            {
                "text": "👥 Поделиться правами админа",
                "url": f"https://t.me/share/url?url={urllib.parse.quote(share_admin_url)}&text={urllib.parse.quote('Вот ссылка с правами администратора каталога тканей VERTEX:')}"
            }
        ])

    reply_markup = {"inline_keyboard": inline_keyboard}

    # 1. Отправляем приветствие с кнопками связи (Telegram / WhatsApp)
    payload = {
        "chat_id": chat_id,
        "text": text,
        "parse_mode": "HTML",
        "reply_markup": reply_markup
    }
    if reply_to_message_id:
        payload["reply_to_message_id"] = reply_to_message_id
    res = telegram_api("sendMessage", payload)
    if (not res or not res.get("ok")) and "reply_to_message_id" in payload:
        payload.pop("reply_to_message_id", None)
        res = telegram_api("sendMessage", payload)

    # 2. Устанавливаем большую кнопку «🧵 КАТАЛОГ ТКАНЕЙ» посередине вместо клавиатуры ввода текста
    kb_res = telegram_api("sendMessage", {
        "chat_id": chat_id,
        "text": "👇 <b>Нажмите большую кнопку «🧵 КАТАЛОГ ТКАНЕЙ» ниже, чтобы открыть каталог:</b>",
        "parse_mode": "HTML",
        "reply_markup": get_catalog_reply_keyboard()
    })

    if (res and res.get("ok")) or (kb_res and kb_res.get("ok")):
        print(f"📩 Отправлено приветствие и нижняя кнопка каталога в чат {chat_id} (@{user_info.get('username') or 'без_ника'})", flush=True)


def handle_admin_command(chat_id: int, user_info: Dict[str, Any], args: str):
    """Обработка команд администрирования и назначения прав."""
    username = (user_info.get("username") or "").lower()
    admins = [a.lower() for a in get_telegram_admins()]

    if username not in admins and "user97455" not in admins and "userr9745" not in admins:
        telegram_api("sendMessage", {
            "chat_id": chat_id,
            "text": "⚠️ У вас нет прав администратора. Попросите действующего владельца выдать вам доступ через команду <code>/add_admin @ваш_username</code>.",
            "parse_mode": "HTML"
        })
        return

    # Добавление нового администратора: /add_admin @username
    if args:
        target = args.strip()
        success = save_telegram_admin(target)
        if success:
            telegram_api("sendMessage", {
                "chat_id": chat_id,
                "text": f"✅ Пользователь <b>{target}</b> успешно назначен администратором!\n\nТеперь он может открывать Mini App с полными правами редактирования товаров и категорий.",
                "parse_mode": "HTML"
            })
        else:
            telegram_api("sendMessage", {
                "chat_id": chat_id,
                "text": "❌ Не удалось сохранить администратора в базе данных. Попробуйте еще раз.",
                "parse_mode": "HTML"
            })
        return

    # Показ списка и панели
    current_list = "\n".join([f"• @{a}" for a in get_telegram_admins()])
    admin_link = f"{WEB_APP_URL}?admin_key=1q1a1z+++A"
    text = (
        f"👑 <b>Панель управления администраторов</b>\n\n"
        f"<b>Текущие администраторы:</b>\n{current_list}\n\n"
        f"▫️ <b>Добавить администратора:</b>\nОтправьте команду <code>/add_admin @username</code>\n\n"
        f"▫️ <b>Секретная ссылка для доступа в 1 клик:</b>\n<code>{admin_link}</code>\n"
        f"<i>(Любой, кто перейдет по этой ссылке, сразу получает доступ к редактированию сайта и каталога)</i>"
    )
    telegram_api("sendMessage", {
        "chat_id": chat_id,
        "text": text,
        "parse_mode": "HTML",
        "reply_markup": {
            "inline_keyboard": [
                [
                    {
                        "text": "⚙️ Открыть панель управления",
                        "web_app": {"url": f"{WEB_APP_URL}?view=admin"}
                    }
                ],
                [
                    {
                        "text": "↗️ Поделиться доступом в Telegram",
                        "url": f"https://t.me/share/url?url={urllib.parse.quote(admin_link)}&text={urllib.parse.quote('Ссылка с правами администратора каталога тканей VERTEX:')}"
                    }
                ]
            ]
        }
    })


def handle_web_app_data(chat_id: int, user_info: Dict[str, Any], web_app_data: Dict[str, Any]):
    """Обрабатывает заказы и данные, отправленные из Mini App."""
    data_str = web_app_data.get("data", "{}")
    try:
        payload = json.loads(data_str)
    except Exception:
        payload = {"text": data_str}

    fabric_name = payload.get("name", "Ткань")
    category = payload.get("category", "")
    price = payload.get("price", "")

    first_name = user_info.get("first_name", "")
    username = f"@{user_info.get('username')}" if user_info.get("username") else f"ID: {user_info.get('id')}"

    text = (
        f"🎉 <b>Спасибо за заказ!</b>\n\n"
        f"Вы выбрали: <b>{fabric_name}</b> ({category})\n"
        f"Цена: <b>{price} ₽ / м.</b>\n\n"
        f"Менеджер свяжется с вами в ближайшее время для подтверждения метража и адреса доставки.\n\n"
        f"Вы также можете написать напрямую менеджеру:\n"
        f"• Telegram: @userr9745 (<a href='{MANAGER_TELEGRAM}'>написать</a>)\n"
        f"• WhatsApp: <a href='{MANAGER_WHATSAPP}'>{MANAGER_PHONE}</a>"
    )
    telegram_api("sendMessage", {
        "chat_id": chat_id,
        "text": text,
        "parse_mode": "HTML",
        "disable_web_page_preview": True
    })


def run_bot():
    """Основной цикл опроса (Long Polling)."""
    if BOT_TOKEN == "PASTE_YOUR_BOT_TOKEN_HERE" or not BOT_TOKEN:
        print("\n" + "=" * 60)
        print("⚠️  ВНИМАНИЕ: Не указан токен Telegram-бота!")
        print("1. Напишите @BotFather в Telegram и создайте бота командой /newbot.")
        print("2. Скопируйте полученный HTTP API токен.")
        print("3. Вставьте его в переменную BOT_TOKEN в файле bot.py или запустите:")
        print("   BOT_TOKEN='ваш_токен' python3 bot.py")
        print("=" * 60 + "\n")
        return

    print("Проверка подключения к Telegram Bot API...")
    me = None
    for attempt in range(5):
        me = telegram_api("getMe")
        if me and me.get("ok"):
            break
        print(f"Повторная попытка подключения к Telegram ({attempt + 1}/5)...")
        time.sleep(2)

    if not me or not me.get("ok"):
        print(f"❌ Ошибка подключения: проверьте правильность BOT_TOKEN: {BOT_TOKEN}")
        return

    bot_user = me["result"]
    print(f"✅ Бот успешно запущен: @{bot_user['username']} ({bot_user['first_name']})")
    print(f"🔗 Привязанный Web App URL: {WEB_APP_URL}")

    setup_bot_profile()
    print("✅ Профиль, аватарка и кнопка меню бота настроены.")

    offset = 0
    print("🚀 Бот слушает сообщения (нажмите Ctrl+C для остановки)...")

    while True:
        try:
            updates = telegram_api("getUpdates", {"offset": offset, "timeout": 25})
            if not updates or not updates.get("ok"):
                time.sleep(2)
                continue

            for update in updates.get("result", []):
                offset = update["update_id"] + 1

                message = update.get("message")
                if not message:
                    continue

                chat_id = message["chat"]["id"]
                user_info = message.get("from", {})
                text = (message.get("text") or "").strip()

                # Проверка данных из Mini App
                if "web_app_data" in message:
                    handle_web_app_data(chat_id, user_info, message["web_app_data"])
                    continue

                # Команды
                msg_id = message.get("message_id")
                if text.startswith("/start"):
                    send_welcome_message(chat_id, user_info, msg_id)
                elif text.startswith("/catalog") or "каталог" in text.lower():
                    telegram_api("sendChatAction", {"chat_id": chat_id, "action": "typing"})
                    telegram_api("sendMessage", {
                        "chat_id": chat_id,
                        "text": (
                            "⏳ <b>Подождите немного, идет загрузка каталога...</b>\n\n"
                            "📲 <b>Интерактивный каталог тканей VERTEX</b>\n\n"
                            "Нажмите на большую кнопку «🧵 КАТАЛОГ ТКАНЕЙ» ниже, чтобы открыть мини-приложение 👇"
                        ),
                        "parse_mode": "HTML",
                        "reply_markup": get_catalog_reply_keyboard()
                    })
                elif text.startswith("/admin") or text.startswith("/admins"):
                    handle_admin_command(chat_id, user_info, "")
                elif text.startswith("/add_admin") or text.startswith("/grant_admin"):
                    parts = text.split(maxsplit=1)
                    arg = parts[1] if len(parts) > 1 else ""
                    handle_admin_command(chat_id, user_info, arg)
                elif text:
                    # На любой текст отправляем приветствие с каталогом
                    send_welcome_message(chat_id, user_info, msg_id)

        except KeyboardInterrupt:
            print("\nБот остановлен пользователем.")
            break
        except Exception as e:
            print(f"Loop error: {e}")
            time.sleep(3)


if __name__ == "__main__":
    run_bot()
