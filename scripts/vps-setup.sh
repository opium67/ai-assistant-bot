#!/bin/bash
set -euo pipefail

APP_DIR="/opt/ai-assistant-bot"

echo "==> Установка Node.js 22..."
curl -fsSL https://deb.nodesource.com/setup_22.x | sudo -E bash -
sudo apt-get install -y nodejs

echo "==> Установка PM2..."
sudo npm install -g pm2

echo "==> Папка приложения: $APP_DIR"
sudo mkdir -p "$APP_DIR"
sudo chown -R "$USER:$USER" "$APP_DIR"

if [ ! -f "$APP_DIR/package.json" ]; then
  echo "Скопируйте файлы проекта в $APP_DIR и запустите скрипт снова."
  exit 1
fi

cd "$APP_DIR"
npm ci

if [ ! -f ".env" ]; then
  echo "Создайте .env из .env.example и запустите скрипт снова."
  exit 1
fi

pm2 delete ai-assistant-bot 2>/dev/null || true
pm2 start ecosystem.config.cjs
pm2 save
sudo env PATH="$PATH:/usr/bin" pm2 startup systemd -u "$USER" --hp "$HOME"

echo "==> Готово! Бот работает 24/7 на сервере."
pm2 status