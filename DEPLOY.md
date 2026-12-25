# Развёртывание

## Railway

1. Создайте один сервис из папки `city-business-mvp`.
2. Установите переменные `BOT_TOKEN`, `JWT_SECRET`, `PORT=3001`, `DATABASE_PATH=/data/game.db`, `CORS_ORIGIN=*`.
3. Подключите постоянный volume к `/data`.
4. Команда сборки: `npm run install:all && npm run build`.
5. Команда запуска: `npm start`.
6. Укажите этому приложению HTTPS URL в BotFather.

Для единичного сервера backend раздаёт собранный frontend из `frontend/dist`.
