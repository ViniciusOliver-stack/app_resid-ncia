-- Modelo de domínio. Todo valor monetário é inteiro em centavos.

-- ───────────── Cadastros únicos (evitam digitar a mesma coisa duas vezes)

CREATE TABLE stores (
  id   INTEGER PRIMARY KEY,
  name TEXT NOT NULL COLLATE NOCASE UNIQUE
) STRICT;

CREATE TABLE products (
  id         INTEGER PRIMARY KEY,
  name       TEXT NOT NULL COLLATE NOCASE UNIQUE,
  unit       TEXT NOT NULL DEFAULT 'un' CHECK (unit IN ('un', 'kg', 'g', 'l', 'ml', 'pct', 'cx')),
  category   TEXT NOT NULL DEFAULT 'outros',
  created_at TEXT NOT NULL
) STRICT;

-- ───────────── Contas fixas (aluguel, condomínio, internet...)

CREATE TABLE recurring_bills (
  id           INTEGER PRIMARY KEY,
  title        TEXT NOT NULL COLLATE NOCASE UNIQUE,
  category     TEXT NOT NULL CHECK (category IN ('aluguel', 'condominio', 'consumo', 'assinatura', 'outros')),
  icon         TEXT NOT NULL DEFAULT 'receipt',
  amount_cents INTEGER CHECK (amount_cents IS NULL OR amount_cents > 0), -- NULL = valor variável, informado a cada mês
  due_day      INTEGER NOT NULL CHECK (due_day BETWEEN 1 AND 31),
  active       INTEGER NOT NULL DEFAULT 1 CHECK (active IN (0, 1)),
  created_by   INTEGER NOT NULL REFERENCES users(id),
  created_at   TEXT NOT NULL
) STRICT;

-- Quem participa da conta e com que peso. Peso 1 para todos = divisão igual.
CREATE TABLE recurring_bill_shares (
  bill_id INTEGER NOT NULL REFERENCES recurring_bills(id) ON DELETE CASCADE,
  user_id INTEGER NOT NULL REFERENCES users(id),
  weight  INTEGER NOT NULL DEFAULT 1 CHECK (weight > 0),
  PRIMARY KEY (bill_id, user_id)
) STRICT, WITHOUT ROWID;

-- ───────────── Cobranças: a conta de um mês ou uma compra da casa

CREATE TABLE charges (
  id           INTEGER PRIMARY KEY,
  kind         TEXT NOT NULL CHECK (kind IN ('fixa', 'compra')),
  recurring_id INTEGER REFERENCES recurring_bills(id),
  competence   TEXT CHECK (competence IS NULL OR competence GLOB '[0-9][0-9][0-9][0-9]-[0-1][0-9]'),
  title        TEXT NOT NULL COLLATE NOCASE,
  description  TEXT,
  icon         TEXT NOT NULL DEFAULT 'package',
  total_cents  INTEGER NOT NULL CHECK (total_cents > 0),
  store_id     INTEGER REFERENCES stores(id),
  due_date     TEXT,
  archived_at  TEXT,
  created_by   INTEGER NOT NULL REFERENCES users(id),
  created_at   TEXT NOT NULL,
  CHECK ((kind = 'fixa') = (recurring_id IS NOT NULL AND competence IS NOT NULL)),
  UNIQUE (recurring_id, competence) -- uma conta fixa gera no máximo uma cobrança por mês
) STRICT;
CREATE UNIQUE INDEX charges_compra_titulo ON charges(title) WHERE kind = 'compra' AND archived_at IS NULL;
CREATE INDEX charges_competence ON charges(competence);

-- Quanto cada morador deve em cada cobrança. A soma fecha com total_cents (validado na API).
CREATE TABLE charge_shares (
  charge_id    INTEGER NOT NULL REFERENCES charges(id) ON DELETE CASCADE,
  user_id      INTEGER NOT NULL REFERENCES users(id),
  amount_cents INTEGER NOT NULL CHECK (amount_cents >= 0),
  PRIMARY KEY (charge_id, user_id)
) STRICT, WITHOUT ROWID;

-- ───────────── Pagamentos e abatimento
-- Um pagamento é dinheiro que o morador colocou. Ele é distribuído entre cobranças
-- (payment_allocations). O que sobra sem distribuir é crédito do morador e é abatido
-- automaticamente das cobranças dele no mês seguinte.

CREATE TABLE payments (
  id           INTEGER PRIMARY KEY,
  payer_id     INTEGER NOT NULL REFERENCES users(id),
  amount_cents INTEGER NOT NULL CHECK (amount_cents > 0),
  method       TEXT NOT NULL CHECK (method IN ('pix', 'credito', 'debito', 'dinheiro', 'boleto', 'transferencia')),
  paid_at      TEXT NOT NULL,
  note         TEXT,
  created_by   INTEGER NOT NULL REFERENCES users(id),
  created_at   TEXT NOT NULL
) STRICT;
CREATE INDEX payments_payer ON payments(payer_id);

CREATE TABLE payment_allocations (
  payment_id   INTEGER NOT NULL REFERENCES payments(id) ON DELETE CASCADE,
  charge_id    INTEGER NOT NULL REFERENCES charges(id),
  amount_cents INTEGER NOT NULL CHECK (amount_cents > 0),
  auto         INTEGER NOT NULL DEFAULT 0 CHECK (auto IN (0, 1)), -- 1 = abatido do crédito pelo sistema
  created_at   TEXT NOT NULL,
  PRIMARY KEY (payment_id, charge_id)
) STRICT, WITHOUT ROWID;
CREATE INDEX payment_allocations_charge ON payment_allocations(charge_id);

-- ───────────── VR: um cartão por morador, cada um com seu dia de recarga

CREATE TABLE vr_cards (
  id                    INTEGER PRIMARY KEY,
  user_id               INTEGER NOT NULL UNIQUE REFERENCES users(id),
  label                 TEXT NOT NULL,
  recharge_day          INTEGER NOT NULL CHECK (recharge_day BETWEEN 1 AND 31),
  recharge_amount_cents INTEGER NOT NULL CHECK (recharge_amount_cents >= 0),
  created_at            TEXT NOT NULL
) STRICT;

CREATE TABLE vr_transactions (
  id           INTEGER PRIMARY KEY,
  card_id      INTEGER NOT NULL REFERENCES vr_cards(id) ON DELETE CASCADE,
  kind         TEXT NOT NULL CHECK (kind IN ('recarga', 'gasto', 'ajuste')),
  amount_cents INTEGER NOT NULL CHECK (amount_cents <> 0), -- positivo entra, negativo sai
  occurred_on  TEXT NOT NULL,
  note         TEXT,
  created_by   INTEGER NOT NULL REFERENCES users(id),
  created_at   TEXT NOT NULL,
  CHECK ((kind = 'recarga' AND amount_cents > 0) OR (kind = 'gasto' AND amount_cents < 0) OR kind = 'ajuste')
) STRICT;
CREATE INDEX vr_transactions_card ON vr_transactions(card_id, occurred_on);
-- Uma recarga por cartão por dia: impede lançar a mesma recarga duas vezes.
CREATE UNIQUE INDEX vr_recarga_unica ON vr_transactions(card_id, occurred_on) WHERE kind = 'recarga';

-- ───────────── Despensa: cada compra de um produto é um lote com início e fim

CREATE TABLE pantry_lots (
  id          INTEGER PRIMARY KEY,
  product_id  INTEGER NOT NULL REFERENCES products(id),
  quantity    REAL NOT NULL CHECK (quantity > 0),
  price_cents INTEGER CHECK (price_cents IS NULL OR price_cents >= 0),
  store_id    INTEGER REFERENCES stores(id),
  vr_tx_id    INTEGER REFERENCES vr_transactions(id) ON DELETE SET NULL,
  bought_by   INTEGER NOT NULL REFERENCES users(id),
  bought_on   TEXT NOT NULL,
  low_at      TEXT, -- marcado como "acabando"
  finished_on TEXT, -- marcado como "acabou"; bought_on → finished_on alimenta a previsão
  created_at  TEXT NOT NULL,
  CHECK (finished_on IS NULL OR finished_on >= bought_on)
) STRICT;
CREATE INDEX pantry_lots_product ON pantry_lots(product_id, bought_on);

-- ───────────── Lista de compras

CREATE TABLE shopping_items (
  id          INTEGER PRIMARY KEY,
  product_id  INTEGER NOT NULL REFERENCES products(id),
  quantity    REAL NOT NULL DEFAULT 1 CHECK (quantity > 0),
  note        TEXT,
  assignee_id INTEGER REFERENCES users(id),
  status      TEXT NOT NULL DEFAULT 'aberto' CHECK (status IN ('aberto', 'comprado', 'cancelado')),
  lot_id      INTEGER REFERENCES pantry_lots(id) ON DELETE SET NULL,
  created_by  INTEGER NOT NULL REFERENCES users(id),
  created_at  TEXT NOT NULL,
  closed_at   TEXT
) STRICT;
-- O mesmo produto não aparece duas vezes na lista aberta.
CREATE UNIQUE INDEX shopping_aberto_unico ON shopping_items(product_id) WHERE status = 'aberto';

-- ───────────── Avisos entre moradores

CREATE TABLE notices (
  id         INTEGER PRIMARY KEY,
  body       TEXT NOT NULL CHECK (length(body) BETWEEN 1 AND 500),
  created_by INTEGER NOT NULL REFERENCES users(id),
  created_at TEXT NOT NULL,
  done_at    TEXT,
  done_by    INTEGER REFERENCES users(id)
) STRICT;

CREATE TABLE notice_recipients (
  notice_id INTEGER NOT NULL REFERENCES notices(id) ON DELETE CASCADE,
  user_id   INTEGER NOT NULL REFERENCES users(id),
  PRIMARY KEY (notice_id, user_id)
) STRICT, WITHOUT ROWID;

-- ───────────── Notificações (central no app + push)

CREATE TABLE notifications (
  id         INTEGER PRIMARY KEY,
  user_id    INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  kind       TEXT NOT NULL,
  title      TEXT NOT NULL,
  body       TEXT,
  link       TEXT,
  dedupe_key TEXT NOT NULL, -- ex.: 'conta-vence:12:2026-12' — o mesmo alerta não é criado duas vezes
  created_at TEXT NOT NULL,
  read_at    TEXT,
  UNIQUE (user_id, dedupe_key)
) STRICT;
CREATE INDEX notifications_user ON notifications(user_id, read_at);

CREATE TABLE push_subscriptions (
  id         INTEGER PRIMARY KEY,
  user_id    INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  endpoint   TEXT NOT NULL UNIQUE,
  p256dh     TEXT NOT NULL,
  auth       TEXT NOT NULL,
  created_at TEXT NOT NULL
) STRICT;
