-- Comprovantes: foto de boleto/conta (ligada a uma cobrança) e de comprovante de pagamento (ligada a um pagamento).
-- A imagem fica no próprio banco. Quem envia primeiro "guarda" o arquivo (sem ligação); ao salvar o item ele é ligado.
CREATE TABLE attachments (
  id INTEGER PRIMARY KEY,
  kind TEXT NOT NULL CHECK (kind IN ('boleto', 'comprovante')),
  mime TEXT NOT NULL,
  size_bytes INTEGER NOT NULL,
  data BLOB NOT NULL,
  uploaded_by INTEGER NOT NULL REFERENCES users(id),
  created_at TEXT NOT NULL
) STRICT;

CREATE INDEX attachments_pending ON attachments (created_at);

ALTER TABLE charges ADD COLUMN attachment_id INTEGER REFERENCES attachments(id) ON DELETE SET NULL;
ALTER TABLE payments ADD COLUMN attachment_id INTEGER REFERENCES attachments(id) ON DELETE SET NULL;
