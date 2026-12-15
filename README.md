# CAFE STOCK

Система управления запасами и закупками для кафе: недельный план потребления,
индивидуальные графики поставщиков, проверка остатков, автоматический расчёт
заказов до следующей поставки, заказы и приёмка.

Стек: React + TypeScript (Vite), Tailwind CSS, shadcn/ui, Supabase (PostgreSQL,
Auth, Row Level Security, Edge Functions), хостинг на Vercel.

## Статус

| Фаза | Что входит | Статус |
| --- | --- | --- |
| 1 | Каркас, схема БД, RLS, авторизация, навигация, Dashboard, модуль расчёта | готово |
| 2 | Поставщики, продукты, категории, недельный план, демо-данные | дальше |
| 3 | Проверка остатков, экран расчёта заказов | — |
| 4 | Заказы, история, подтверждение, приёмка, PDF/CSV | — |
| 5 | Пользователи, журнал действий, адаптив, сквозные тесты | — |

## Структура

```
src/                         frontend (features/*, components/ui — shadcn, i18n/en.json — все тексты)
supabase/migrations/         SQL-миграции: схема, RLS, RPC
supabase/functions/_shared/domain/   бизнес-логика расчёта (общая для сервера и тестов)
supabase/functions/calculate-orders/ Edge Function расчёта заказов
supabase/seed/bootstrap.sql  первичная настройка: кафе + первый администратор
tests/domain/                unit-тесты расчёта (Vitest)
tests/db/                    тесты RLS и RPC на PostgreSQL
```

## Логика расчёта (кратко)

Заказ, оформленный сейчас, покрывает потребление с дня **своей** доставки (D1)
до дня **следующей возможной** доставки (D2), не включая D2. Текущий остаток
нужен только для оценки, сколько останется к утру D1. Нехватка до D1 не
превращается в заказ, а показывается предупреждением.

```
остаток к утру D1 = остаток − план до D1 + ожидаемые поставки до D1 (по дням, не ниже 0)
нужно             = план D1…D2−1 + страховой запас − остаток к утру D1 − ожидаемые поставки в окне
к заказу          = max(нужно, мин. заказ), округлено вверх до кратного упаковке (0, если нужно ≤ 0)
```

Заказанное не считается остатком до приёмки. Поставки с прошедшей датой без
приёмки не учитываются и выводятся предупреждением. Код с комментариями:
`supabase/functions/_shared/domain/calculateOrder.ts`.

## Настройка Supabase (облако)

1. Создайте проект на https://supabase.com/dashboard. Регион ближе к Амстердаму, например `eu-central-1`.
2. **Authentication → Sign In / Providers**: выключите *Allow new users to sign up*.
   Аккаунты создаёт администратор.
3. Примените миграции одним из способов:
   - через CLI: `npx supabase login`, `npx supabase link --project-ref <ref>`, `npx supabase db push`;
   - или вручную: выполните по порядку файлы из `supabase/migrations/` в **SQL Editor**.
4. Разверните функцию расчёта: `npx supabase functions deploy calculate-orders`.
   Переменные `SUPABASE_URL` и `SUPABASE_ANON_KEY` Supabase подставляет сам.
5. Создайте первого пользователя: **Authentication → Users → Add user** (email + пароль,
   отметьте *Auto Confirm User*).
6. Откройте `supabase/seed/bootstrap.sql`, впишите его email и название кафе, выполните в **SQL Editor**.
7. Ключи для фронтенда: **Project Settings → API** (или **Data API**):
   `Project URL` и publishable key (`sb_publishable_…`, в старых проектах — `anon public`). Ключ `service_role` во фронтенд **не** вставляйте никогда.

## Запуск локально

```bash
npm install
cp .env.example .env.local   # впишите URL и publishable key
npm run dev                  # http://localhost:5173
```

### Полностью локальный Supabase (нужен Docker)

```bash
npx supabase start           # поднимает Postgres, Auth, API, Edge Functions и применяет миграции
# URL и ANON_KEY из вывода команды → .env.local
```

Пользователей создайте через http://127.0.0.1:54323 (Studio) или Auth Admin API,
затем выполните `supabase/seed/bootstrap.sql` в локальной БД.

## Тесты

```bash
npm test                     # расчёт закупок (Vitest)
npm run test:db              # RLS и RPC на чистом PostgreSQL: PGHOST/PGPORT/PGUSER должны указывать на сервер
npm run check:functions      # проверка типов Edge Function (Deno)
npm run build                # проверка типов и сборка фронтенда
```

## Деплой на Vercel

1. Импортируйте репозиторий в Vercel (Framework preset: Vite).
2. В **Settings → Environment Variables** добавьте `VITE_SUPABASE_URL` и `VITE_SUPABASE_ANON_KEY`.
3. В Supabase: **Authentication → URL Configuration → Site URL** = адрес приложения на Vercel.

`vercel.json` уже настраивает SPA-маршрутизацию.

## Правила

- Пароли хранит только Supabase Auth.
- RLS включён на всех таблицах, проверяется тестами в `tests/db`.
- Подтверждение, смена статуса и приёмка заказа идут только через RPC с блокировкой строки
  и проверкой версии, поэтому двойное подтверждение невозможно.
- Все временные отметки — `timestamptz`, бизнес-даты считаются в часовом поясе кафе (`Europe/Amsterdam`).
- Приложение никогда не отправляет заказы поставщикам само.
