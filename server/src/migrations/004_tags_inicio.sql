-- Data de início das contas fixas, tags personalizáveis e índices do registro de atividade.

ALTER TABLE recurring_bills ADD COLUMN starts_on TEXT; -- AAAA-MM-DD; nenhuma cobrança nasce antes do mês desta data
UPDATE recurring_bills SET starts_on = substr(created_at, 1, 10);

CREATE TABLE tags (
  id         INTEGER PRIMARY KEY,
  name       TEXT NOT NULL COLLATE NOCASE UNIQUE,
  color      TEXT NOT NULL CHECK (color IN ('blue', 'purple', 'emerald', 'amber', 'rose', 'cyan', 'orange', 'teal', 'zinc')),
  created_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
  created_at TEXT NOT NULL,
  CHECK (length(name) BETWEEN 1 AND 24)
) STRICT;

CREATE TABLE charge_tags (
  charge_id INTEGER NOT NULL REFERENCES charges(id) ON DELETE CASCADE,
  tag_id    INTEGER NOT NULL REFERENCES tags(id) ON DELETE CASCADE,
  PRIMARY KEY (charge_id, tag_id)
) STRICT, WITHOUT ROWID;

CREATE TABLE bill_tags (
  bill_id INTEGER NOT NULL REFERENCES recurring_bills(id) ON DELETE CASCADE,
  tag_id  INTEGER NOT NULL REFERENCES tags(id) ON DELETE CASCADE,
  PRIMARY KEY (bill_id, tag_id)
) STRICT, WITHOUT ROWID;

INSERT INTO tags (name, color, created_at) VALUES
  ('Moradia', 'blue', strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  ('Utilidades', 'amber', strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  ('Internet', 'cyan', strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  ('Móveis', 'orange', strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  ('Eletrodomésticos', 'purple', strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  ('Manutenção', 'teal', strftime('%Y-%m-%dT%H:%M:%fZ', 'now'));

CREATE INDEX audit_log_actor ON audit_log(actor_id, id);
