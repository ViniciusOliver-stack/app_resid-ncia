-- Uma alocação cobre a parte de um morador (beneficiário) numa cobrança. Se quem pagou
-- (payments.payer_id) é outro, ele adiantou o dinheiro e o beneficiário passa a dever a ele.
-- A tabela ainda estava vazia, então pode ser recriada com a coluna nova na chave.
DROP INDEX payment_allocations_charge;
DROP TABLE payment_allocations;
CREATE TABLE payment_allocations (
  payment_id     INTEGER NOT NULL REFERENCES payments(id) ON DELETE CASCADE,
  charge_id      INTEGER NOT NULL REFERENCES charges(id),
  beneficiary_id INTEGER NOT NULL REFERENCES users(id),
  amount_cents   INTEGER NOT NULL CHECK (amount_cents > 0),
  auto           INTEGER NOT NULL DEFAULT 0 CHECK (auto IN (0, 1)), -- 1 = abatido do crédito pelo sistema
  created_at     TEXT NOT NULL,
  PRIMARY KEY (payment_id, charge_id, beneficiary_id)
) STRICT, WITHOUT ROWID;
CREATE INDEX payment_allocations_charge ON payment_allocations(charge_id, beneficiary_id);

-- Acertos entre moradores: "Ana repassou R$ 400 ao Vinicius".
-- Não é pagamento de conta; só ajusta quem deve a quem.

CREATE TABLE settlements (
  id           INTEGER PRIMARY KEY,
  from_user    INTEGER NOT NULL REFERENCES users(id),
  to_user      INTEGER NOT NULL REFERENCES users(id),
  amount_cents INTEGER NOT NULL CHECK (amount_cents > 0),
  settled_on   TEXT NOT NULL,
  note         TEXT,
  created_by   INTEGER NOT NULL REFERENCES users(id),
  created_at   TEXT NOT NULL,
  CHECK (from_user <> to_user)
) STRICT;
